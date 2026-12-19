import {
  getClientEngineError,
  getClientEngineErrorCode,
  getClientEngineStatus,
  getYtDlpRuntimeDiagnostics,
  resetClientEngine,
  subscribeEngineState,
  type ClientEngineStatus,
} from '@/modules/downloader/extractors/ytDlpClient';
import {
  detectRuntimeCapabilities,
  type RuntimeCapabilities,
} from '@/modules/downloader/workers/extractorCapabilities';
import {
  db,
  type RuntimeAssetMetadataRecord,
  type RuntimeStateRecord,
} from '@/storage/db/mediaDb';
import {
  clearAllRuntimeCaches,
  fetchAndVerifyAsset,
  isCacheStorageSupported,
  listAppRuntimeCaches,
  preflightStorageQuota,
  promoteStagingCache,
  reconcileCacheNamespace,
  stagingNamespaceFor,
  verifyAndBufferResponse,
  type AssetReconciliationEntry,
  type VerifiedAssetPayload,
} from './runtimeCacheRepo';
import { fetchRuntimeManifest } from './runtimeCatalog';
import {
  RUNTIME_ID,
  type RuntimeAssetManifest,
  type RuntimeAssetSpec,
} from './runtimeManifestSchema';

export type RuntimeCacheState =
  | 'unknown'
  | 'checking'
  | 'not-prepared'
  | 'partial'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'outdated'
  | 'repair-needed'
  | 'failed'
  | 'unsupported';

export interface RuntimeProgressSnapshot {
  phase: 'downloading' | 'verifying';
  completedAssets: number;
  totalAssets: number;
  bytesLoaded: number;
  bytesTotal: number;
  currentAssetId: string | null;
}

export interface RuntimeErrorInfo {
  code: string;
  message: string;
  timestamp: number;
}

export interface RuntimeStatusSnapshot {
  cacheState: RuntimeCacheState;
  engineState: ClientEngineStatus;
  manifest: RuntimeAssetManifest | null;
  activeNamespace: string | null;
  targetNamespace: string | null;
  validRequiredCount: number;
  totalRequiredCount: number;
  totalCachedBytes: number;
  estimatedTotalBytes: number;
  progress: RuntimeProgressSnapshot | null;
  autoPrepare: boolean;
  lastError: RuntimeErrorInfo | null;
  lastCheckedAt: number | null;
  lastPreparedAt: number | null;
  capabilities: RuntimeCapabilities | null;
  assets: AssetReconciliationEntry[];
}

export interface RuntimeManagerStorageAdapter {
  getStateRecord: () => Promise<RuntimeStateRecord | undefined>;
  putStateRecord: (record: RuntimeStateRecord) => Promise<void>;
  replaceAssetsForNamespace: (
    namespace: string,
    records: RuntimeAssetMetadataRecord[]
  ) => Promise<void>;
  clearAllRuntimeRecords: () => Promise<void>;
}

const defaultStorageAdapter: RuntimeManagerStorageAdapter = {
  getStateRecord: () => db.runtimeStates.get(RUNTIME_ID),
  putStateRecord: async (record) => {
    await db.runtimeStates.put(record);
  },
  replaceAssetsForNamespace: async (namespace, records) => {
    await db.runtimeAssets.where('namespace').equals(namespace).delete();
    if (records.length > 0) {
      await db.runtimeAssets.bulkPut(records);
    }
  },
  clearAllRuntimeRecords: async () => {
    await db.runtimeAssets.clear();
  },
};

export interface RuntimeManagerDeps {
  loadManifest?: () => Promise<RuntimeAssetManifest>;
  storage?: RuntimeManagerStorageAdapter;
  fetchImpl?: typeof fetch;
  getEngineStatus?: () => ClientEngineStatus;
  subscribeEngine?: (cb: (status: ClientEngineStatus) => void) => () => void;
  resetEngine?: () => Promise<void>;
  getCapabilities?: () => RuntimeCapabilities;
  concurrency?: number;
}

function classifyErrorCode(err: unknown): { code: string; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const colonIdx = msg.indexOf(':');
  if (colonIdx > 0 && /^[A-Z0-9_]+$/.test(msg.slice(0, colonIdx))) {
    return {
      code: msg.slice(0, colonIdx),
      message: msg.slice(colonIdx + 1).trim(),
    };
  }
  return { code: 'RUNTIME_OP_FAILED', message: msg };
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as { connection?: { saveData?: boolean } }).connection;
  return Boolean(conn?.saveData);
}

function notifyServiceWorkerRuntimeUrls(manifest: RuntimeAssetManifest | null): void {
  if (
    !manifest ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !navigator.serviceWorker.controller
  ) {
    return;
  }
  try {
    navigator.serviceWorker.controller.postMessage({
      type: 'SET_RUNTIME_URLS',
      urls: manifest.assets.map((asset) => asset.url),
    });
  } catch {
    // Ignore SW messaging failures
  }
}

export class RuntimeManager {
  private readonly deps: Required<RuntimeManagerDeps>;
  private listeners = new Set<(snapshot: RuntimeStatusSnapshot) => void>();
  private unsubEngine: (() => void) | null = null;
  private initPromise: Promise<RuntimeStatusSnapshot> | null = null;
  private activeMutation: Promise<RuntimeStatusSnapshot> | null = null;
  private abortController: AbortController | null = null;
  private state: RuntimeStatusSnapshot;

  constructor(deps: RuntimeManagerDeps = {}) {
    this.deps = {
      loadManifest: deps.loadManifest ?? (() => fetchRuntimeManifest()),
      storage: deps.storage ?? defaultStorageAdapter,
      fetchImpl: deps.fetchImpl ?? fetch,
      getEngineStatus: deps.getEngineStatus ?? getClientEngineStatus,
      subscribeEngine: deps.subscribeEngine ?? subscribeEngineState,
      resetEngine: deps.resetEngine ?? resetClientEngine,
      getCapabilities: deps.getCapabilities ?? detectRuntimeCapabilities,
      concurrency: deps.concurrency ?? 2,
    };

    this.state = {
      cacheState: 'unknown',
      engineState: 'idle',
      manifest: null,
      activeNamespace: null,
      targetNamespace: null,
      validRequiredCount: 0,
      totalRequiredCount: 0,
      totalCachedBytes: 0,
      estimatedTotalBytes: 0,
      progress: null,
      autoPrepare: false,
      lastError: null,
      lastCheckedAt: null,
      lastPreparedAt: null,
      capabilities: null,
      assets: [],
    };
  }

  getSnapshot(): RuntimeStatusSnapshot {
    return this.state;
  }

  subscribe(listener: (snapshot: RuntimeStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    if (!this.unsubEngine) {
      this.unsubEngine = this.deps.subscribeEngine((engineState) => {
        const engineErr = getClientEngineError();
        const engineCode = getClientEngineErrorCode();
        this.patchState({
          engineState,
          ...(engineState === 'failed' && engineErr
            ? {
                lastError: {
                  code: engineCode ?? 'ENGINE_INITIALIZATION_FAILED',
                  message: engineErr,
                  timestamp: Date.now(),
                },
              }
            : {}),
        });
      });
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.unsubEngine) {
        this.unsubEngine();
        this.unsubEngine = null;
      }
    };
  }

  private patchState(partial: Partial<RuntimeStatusSnapshot>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  /**
   * Initializes runtime state from Dexie metadata + fast CacheStorage reconciliation.
   * Never downloads WASM binaries automatically unless persisted autoPrepare === true.
   */
  initialize(): Promise<RuntimeStatusSnapshot> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const caps = this.deps.getCapabilities();
      const persisted = await this.deps.storage.getStateRecord().catch(() => undefined);
      this.patchState({
        capabilities: caps,
        engineState: this.deps.getEngineStatus(),
        autoPrepare: persisted?.autoPrepare ?? false,
        activeNamespace: persisted?.activeNamespace ?? null,
        lastCheckedAt: persisted?.lastCheckedAt ?? null,
        lastPreparedAt: persisted?.lastPreparedAt ?? null,
      });

      const snapshot = await this.checkRuntime(false);

      if (
        snapshot.autoPrepare &&
        snapshot.cacheState !== 'ready' &&
        snapshot.cacheState !== 'unsupported' &&
        typeof navigator !== 'undefined' &&
        navigator.onLine !== false &&
        !isSaveDataEnabled()
      ) {
        void this.prepare().catch(() => undefined);
      }

      return this.state;
    })();
    return this.initPromise;
  }

  async checkRuntime(deepVerify = true): Promise<RuntimeStatusSnapshot> {
    if (this.activeMutation) return this.activeMutation;

    if (!isCacheStorageSupported()) {
      this.patchState({
        cacheState: 'unsupported',
        engineState: this.deps.getEngineStatus(),
        lastCheckedAt: Date.now(),
      });
      return this.state;
    }

    this.patchState({ cacheState: 'checking', engineState: this.deps.getEngineStatus() });

    try {
      const manifest = await this.deps.loadManifest();
      notifyServiceWorkerRuntimeUrls(manifest);

      const persisted = await this.deps.storage.getStateRecord().catch(() => undefined);
      const reconciliation = await reconcileCacheNamespace(
        manifest,
        manifest.cacheNamespace,
        deepVerify
      );

      const allRuntimeCaches = listAppRuntimeCaches(await caches.keys()).filter(
        (key) => !key.endsWith('-staging')
      );
      const hasOlderVersionCache = allRuntimeCaches.some(
        (key) => key !== manifest.cacheNamespace
      );

      let nextCacheState: RuntimeCacheState;
      let activeNamespace: string | null = null;

      if (
        reconciliation.totalRequiredCount > 0 &&
        reconciliation.validRequiredCount === reconciliation.totalRequiredCount
      ) {
        nextCacheState = 'ready';
        activeNamespace = manifest.cacheNamespace;
      } else if (reconciliation.invalidIds.length > 0) {
        nextCacheState = 'repair-needed';
        activeNamespace = manifest.cacheNamespace;
      } else if (hasOlderVersionCache) {
        nextCacheState = 'outdated';
        activeNamespace =
          allRuntimeCaches.find((key) => key !== manifest.cacheNamespace) ?? null;
      } else if (reconciliation.validRequiredCount > 0) {
        nextCacheState = 'partial';
        activeNamespace = manifest.cacheNamespace;
      } else {
        nextCacheState = 'not-prepared';
        activeNamespace = null;
      }

      const now = Date.now();
      const record: RuntimeStateRecord = {
        id: RUNTIME_ID,
        runtimeId: RUNTIME_ID,
        activeVersion: activeNamespace ? manifest.runtimeVersion : persisted?.activeVersion ?? '',
        activeManifestVersion: manifest.manifestVersion,
        activeNamespace: activeNamespace ?? '',
        lastKnownCacheState: nextCacheState,
        autoPrepare: persisted?.autoPrepare ?? this.state.autoPrepare,
        lastCheckedAt: now,
        lastPreparedAt: nextCacheState === 'ready' ? persisted?.lastPreparedAt ?? now : persisted?.lastPreparedAt,
        lastError: null,
        updatedAt: now,
      };
      await this.deps.storage.putStateRecord(record).catch(() => undefined);

      const assetRecords: RuntimeAssetMetadataRecord[] = reconciliation.perAsset.map((entry) => ({
        id: `${manifest.cacheNamespace}::${entry.assetId}`,
        namespace: manifest.cacheNamespace,
        assetId: entry.assetId,
        url: entry.url,
        status: entry.status,
        bytes: entry.bytes,
        contentType: entry.contentType,
        verifiedAt: entry.status === 'verified' ? now : undefined,
        error: entry.error,
        updatedAt: now,
      }));
      await this.deps.storage
        .replaceAssetsForNamespace(manifest.cacheNamespace, assetRecords)
        .catch(() => undefined);

      this.patchState({
        cacheState: nextCacheState,
        engineState: this.deps.getEngineStatus(),
        manifest,
        activeNamespace,
        targetNamespace: manifest.cacheNamespace,
        validRequiredCount: reconciliation.validRequiredCount,
        totalRequiredCount: reconciliation.totalRequiredCount,
        totalCachedBytes: reconciliation.totalCachedBytes,
        estimatedTotalBytes: manifest.estimatedTotalBytes,
        lastCheckedAt: now,
        lastPreparedAt: record.lastPreparedAt ?? null,
        lastError: null,
        assets: reconciliation.perAsset,
      });

      return this.state;
    } catch (err) {
      const classified = classifyErrorCode(err);
      this.patchState({
        cacheState: 'failed',
        lastError: { ...classified, timestamp: Date.now() },
        lastCheckedAt: Date.now(),
      });
      return this.state;
    }
  }

  prepare(options?: { forceRedownload?: boolean }): Promise<RuntimeStatusSnapshot> {
    if (this.activeMutation) return this.activeMutation;

    const task = (async (): Promise<RuntimeStatusSnapshot> => {
      if (!isCacheStorageSupported()) {
        this.patchState({
          cacheState: 'unsupported',
          lastError: {
            code: 'CACHE_STORAGE_UNAVAILABLE',
            message: 'Browser CacheStorage API is unavailable.',
            timestamp: Date.now(),
          },
        });
        return this.state;
      }

      const controller = new AbortController();
      this.abortController = controller;

      let manifest: RuntimeAssetManifest | null = null;
      let stagingNs: string | null = null;

      try {
        this.patchState({
          cacheState: 'checking',
          lastError: null,
          progress: null,
        });

        manifest = await this.deps.loadManifest();
        notifyServiceWorkerRuntimeUrls(manifest);

        const targetNs = manifest.cacheNamespace;
        stagingNs = stagingNamespaceFor(targetNs);
        const totalAssets = manifest.assets.length;

        await preflightStorageQuota(manifest.estimatedTotalBytes);

        // Reuse already-valid assets in target or staging unless forceRedownload is requested.
        const existingTarget = !options?.forceRedownload
          ? await caches.open(targetNs)
          : null;
        const stagingCache = await caches.open(stagingNs);

        const assetsToFetch: RuntimeAssetSpec[] = [];
        const verifiedAssets = new Map<string, VerifiedAssetPayload>();
        let completedAssets = 0;
        let bytesLoaded = 0;
        const bytesTotal = manifest.estimatedTotalBytes;

        this.patchState({
          manifest,
          targetNamespace: targetNs,
          estimatedTotalBytes: manifest.estimatedTotalBytes,
          totalRequiredCount: manifest.assets.filter((a) => a.required).length,
          cacheState: 'downloading',
          progress: {
            phase: 'downloading',
            completedAssets: 0,
            totalAssets,
            bytesLoaded: 0,
            bytesTotal,
            currentAssetId: null,
          },
        });

        for (const spec of manifest.assets) {
          if (controller.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }

          let reused: VerifiedAssetPayload | null = null;
          if (!options?.forceRedownload) {
            const candidate =
              (await stagingCache.match(spec.url)) ??
              (existingTarget ? await existingTarget.match(spec.url) : undefined);
            if (candidate) {
              try {
                reused = await verifyAndBufferResponse(spec, candidate);
              } catch {
                reused = null;
              }
            }
          }

          if (reused) {
            await stagingCache.put(spec.url, reused.responseToCache.clone());
            verifiedAssets.set(spec.id, reused);
            completedAssets += 1;
            bytesLoaded += reused.bytes;
          } else {
            assetsToFetch.push(spec);
          }
        }

        const updateProgress = (
          phase: 'downloading' | 'verifying',
          currentAssetId: string | null
        ) => {
          this.patchState({
            cacheState: phase === 'downloading' ? 'downloading' : 'verifying',
            progress: {
              phase,
              completedAssets,
              totalAssets,
              bytesLoaded,
              bytesTotal: Math.max(bytesTotal, bytesLoaded),
              currentAssetId,
            },
          });
        };

        updateProgress('downloading', assetsToFetch[0]?.id ?? null);

        // Bounded concurrency pool (default 2) prevents flooding low-RAM mobile browsers.
        let cursor = 0;
        const workerCount = Math.min(
          Math.max(1, this.deps.concurrency),
          Math.max(1, assetsToFetch.length)
        );

        const workers = Array.from({ length: workerCount }, async () => {
          while (cursor < assetsToFetch.length) {
            if (controller.signal.aborted) {
              throw new DOMException('Aborted', 'AbortError');
            }
            const spec = assetsToFetch[cursor];
            cursor += 1;
            updateProgress('downloading', spec.id);

            let lastProgressEmit = 0;
            const payload = await fetchAndVerifyAsset(
              spec,
              controller.signal,
              (chunkBytes) => {
                bytesLoaded += chunkBytes;
                const now = Date.now();
                if (now - lastProgressEmit >= 80) {
                  lastProgressEmit = now;
                  updateProgress('downloading', spec.id);
                }
              },
              this.deps.fetchImpl
            );

            await stagingCache.put(spec.url, payload.responseToCache.clone());
            verifiedAssets.set(spec.id, payload);
            completedAssets += 1;
            updateProgress('downloading', spec.id);
          }
        });

        await Promise.all(workers);

        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        updateProgress('verifying', null);
        await promoteStagingCache(stagingNs, targetNs);

        const now = Date.now();
        const reconciliation = await reconcileCacheNamespace(manifest, targetNs, false);

        const persisted = await this.deps.storage.getStateRecord().catch(() => undefined);
        const stateRecord: RuntimeStateRecord = {
          id: RUNTIME_ID,
          runtimeId: RUNTIME_ID,
          activeVersion: manifest.runtimeVersion,
          activeManifestVersion: manifest.manifestVersion,
          activeNamespace: targetNs,
          lastKnownCacheState: 'ready',
          autoPrepare: persisted?.autoPrepare ?? this.state.autoPrepare,
          lastCheckedAt: now,
          lastPreparedAt: now,
          lastError: null,
          updatedAt: now,
        };
        await this.deps.storage.putStateRecord(stateRecord).catch(() => undefined);

        const assetRecords: RuntimeAssetMetadataRecord[] = manifest.assets.map((spec) => {
          const v = verifiedAssets.get(spec.id);
          return {
            id: `${targetNs}::${spec.id}`,
            namespace: targetNs,
            assetId: spec.id,
            url: spec.url,
            status: v ? 'verified' : 'missing',
            bytes: v?.bytes ?? 0,
            sha256: v?.sha256,
            contentType: v?.contentType,
            etag: v?.etag,
            verifiedAt: v ? now : undefined,
            updatedAt: now,
          };
        });
        await this.deps.storage
          .replaceAssetsForNamespace(targetNs, assetRecords)
          .catch(() => undefined);

        if (this.deps.getEngineStatus() === 'failed') {
          await this.deps.resetEngine();
        }

        this.patchState({
          cacheState: 'ready',
          engineState: this.deps.getEngineStatus(),
          manifest,
          activeNamespace: targetNs,
          targetNamespace: targetNs,
          validRequiredCount: reconciliation.validRequiredCount,
          totalRequiredCount: reconciliation.totalRequiredCount,
          totalCachedBytes: reconciliation.totalCachedBytes,
          estimatedTotalBytes: manifest.estimatedTotalBytes,
          progress: null,
          lastError: null,
          lastCheckedAt: now,
          lastPreparedAt: now,
          assets: reconciliation.perAsset,
        });

        return this.state;
      } catch (err) {
        if (stagingNs && isCacheStorageSupported()) {
          await caches.delete(stagingNs).catch(() => undefined);
        }

        if (isAbortError(err)) {
          this.patchState({ progress: null, lastError: null });
          // Reconcile without blocking on mutation lock
          this.activeMutation = null;
          return this.checkRuntime(false);
        }

        const classified = classifyErrorCode(err);
        this.patchState({
          cacheState: 'failed',
          progress: null,
          lastError: { ...classified, timestamp: Date.now() },
        });
        return this.state;
      } finally {
        this.abortController = null;
        this.activeMutation = null;
      }
    })();

    this.activeMutation = task;
    return task;
  }

  updateRuntime(): Promise<RuntimeStatusSnapshot> {
    return this.prepare({ forceRedownload: false });
  }

  repairCache(): Promise<RuntimeStatusSnapshot> {
    return this.prepare({ forceRedownload: true });
  }

  cancel(): void {
    this.abortController?.abort();
  }

  async clearCache(): Promise<RuntimeStatusSnapshot> {
    if (this.abortController) {
      this.abortController.abort();
    }
    if (this.activeMutation) {
      await this.activeMutation.catch(() => undefined);
    }

    const task = (async () => {
      await clearAllRuntimeCaches();
      await this.deps.storage.clearAllRuntimeRecords().catch(() => undefined);

      const persisted = await this.deps.storage.getStateRecord().catch(() => undefined);
      const now = Date.now();
      await this.deps.storage
        .putStateRecord({
          id: RUNTIME_ID,
          runtimeId: RUNTIME_ID,
          activeVersion: '',
          activeManifestVersion: this.state.manifest?.manifestVersion ?? 1,
          activeNamespace: '',
          lastKnownCacheState: 'not-prepared',
          autoPrepare: persisted?.autoPrepare ?? this.state.autoPrepare,
          lastCheckedAt: now,
          lastPreparedAt: undefined,
          lastError: null,
          updatedAt: now,
        })
        .catch(() => undefined);

      if (this.deps.getEngineStatus() === 'failed') {
        await this.deps.resetEngine();
      }

      const emptyAssets: AssetReconciliationEntry[] = (this.state.manifest?.assets ?? []).map(
        (spec) => ({
          assetId: spec.id,
          url: spec.url,
          required: spec.required,
          originType: spec.originType,
          status: 'missing',
          bytes: 0,
        })
      );

      this.patchState({
        cacheState: isCacheStorageSupported() ? 'not-prepared' : 'unsupported',
        engineState: this.deps.getEngineStatus(),
        activeNamespace: null,
        validRequiredCount: 0,
        totalCachedBytes: 0,
        progress: null,
        lastError: null,
        lastCheckedAt: now,
        lastPreparedAt: null,
        assets: emptyAssets,
      });

      return this.state;
    })();

    this.activeMutation = task;
    try {
      return await task;
    } finally {
      this.activeMutation = null;
    }
  }

  async setAutoPrepare(enabled: boolean): Promise<void> {
    const persisted = await this.deps.storage.getStateRecord().catch(() => undefined);
    const now = Date.now();
    await this.deps.storage
      .putStateRecord({
        id: RUNTIME_ID,
        runtimeId: RUNTIME_ID,
        activeVersion: persisted?.activeVersion ?? this.state.manifest?.runtimeVersion ?? '',
        activeManifestVersion:
          persisted?.activeManifestVersion ?? this.state.manifest?.manifestVersion ?? 1,
        activeNamespace: persisted?.activeNamespace ?? this.state.activeNamespace ?? '',
        lastKnownCacheState: persisted?.lastKnownCacheState ?? this.state.cacheState,
        autoPrepare: enabled,
        lastCheckedAt: persisted?.lastCheckedAt ?? this.state.lastCheckedAt ?? undefined,
        lastPreparedAt: persisted?.lastPreparedAt ?? this.state.lastPreparedAt ?? undefined,
        lastError: persisted?.lastError ?? null,
        updatedAt: now,
      })
      .catch(() => undefined);

    this.patchState({ autoPrepare: enabled });
  }

  getDiagnosticsReport(): Record<string, unknown> {
    return {
      runtimeId: RUNTIME_ID,
      runtimeVersion: this.state.manifest?.runtimeVersion ?? null,
      manifestVersion: this.state.manifest?.manifestVersion ?? null,
      pyodideVersion: this.state.manifest?.pyodideVersion ?? null,
      ffmpegCoreVersion: this.state.manifest?.ffmpegCoreVersion ?? null,
      cacheState: this.state.cacheState,
      engineState: this.state.engineState,
      activeNamespace: this.state.activeNamespace,
      targetNamespace: this.state.targetNamespace,
      validRequiredCount: this.state.validRequiredCount,
      totalRequiredCount: this.state.totalRequiredCount,
      totalCachedBytes: this.state.totalCachedBytes,
      estimatedTotalBytes: this.state.estimatedTotalBytes,
      autoPrepare: this.state.autoPrepare,
      lastCheckedAt: this.state.lastCheckedAt,
      lastPreparedAt: this.state.lastPreparedAt,
      lastError: this.state.lastError,
      capabilities: this.state.capabilities,
      ytdlpRuntime: getYtDlpRuntimeDiagnostics(),
      assets: this.state.assets.map((asset) => ({
        assetId: asset.assetId,
        originType: asset.originType,
        required: asset.required,
        status: asset.status,
        bytes: asset.bytes,
        ...(asset.error ? { error: asset.error } : {}),
      })),
    };
  }
}

export const runtimeManager = new RuntimeManager();
