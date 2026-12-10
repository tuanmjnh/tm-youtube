import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAndBufferResponse } from '@/modules/downloader/runtime/runtimeCacheRepo';
import type { RuntimeAssetManifest } from '@/modules/downloader/runtime/runtimeManifestSchema';
import {
  RuntimeManager,
  type RuntimeManagerStorageAdapter,
} from '@/modules/downloader/runtime/runtimeManager';
import type { RuntimeAssetMetadataRecord, RuntimeStateRecord } from '@/storage/db/mediaDb';

function createMemoryCacheStorage() {
  const store = new Map<string, Map<string, Response>>();
  return {
    store,
    api: {
      async open(name: string) {
        let bucket = store.get(name);
        if (!bucket) {
          bucket = new Map();
          store.set(name, bucket);
        }
        return {
          async match(req: RequestInfo | URL) {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
            const found = bucket!.get(key);
            return found ? found.clone() : undefined;
          },
          async put(req: RequestInfo | URL, res: Response) {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
            bucket!.set(key, res.clone());
          },
          async keys() {
            return Array.from(bucket!.keys()).map((url) => ({ url }) as Request);
          },
        };
      },
      async keys() {
        return Array.from(store.keys());
      },
      async delete(name: string) {
        return store.delete(name);
      },
    },
  };
}

function createMemoryStorage(): RuntimeManagerStorageAdapter & {
  getState: () => RuntimeStateRecord | undefined;
  getAssets: () => RuntimeAssetMetadataRecord[];
} {
  let stateRecord: RuntimeStateRecord | undefined;
  let assetRecords: RuntimeAssetMetadataRecord[] = [];
  return {
    getState: () => stateRecord,
    getAssets: () => assetRecords,
    getStateRecord: async () => stateRecord,
    putStateRecord: async (record) => {
      stateRecord = record;
    },
    replaceAssetsForNamespace: async (namespace, records) => {
      assetRecords = [
        ...assetRecords.filter((a) => a.namespace !== namespace),
        ...records,
      ];
    },
    clearAllRuntimeRecords: async () => {
      assetRecords = [];
    },
  };
}

function makeTestManifest(): RuntimeAssetManifest {
  const vendorBytes = Buffer.from('export const x = 1;');
  const vendorSha = createHash('sha256').update(vendorBytes).digest('hex');
  return {
    manifestVersion: 1,
    runtimeId: 'ytdlp-wasm',
    runtimeVersion: '0.8.0',
    pyodideVersion: '314.0.8',
    ffmpegCoreVersion: '0.19.0',
    cacheNamespace: 'tm-youtube-runtime-ytdlp-wasm-v0.8.0-m1',
    estimatedTotalBytes: vendorBytes.byteLength + 16,
    assets: [
      {
        id: 'vendor_browser',
        url: '/vendor/yt-dlp-wasm/src/browser.mjs',
        kind: 'script',
        originType: 'self-hosted',
        required: true,
        corsRequired: false,
        expectedContentType: 'javascript',
        expectedBytes: vendorBytes.byteLength,
        sha256: vendorSha,
        cacheable: true,
      },
      {
        id: 'pyodide_entry',
        url: 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs',
        kind: 'script',
        originType: 'cdn-cors',
        required: true,
        corsRequired: true,
        expectedContentType: 'javascript',
        cacheable: true,
      },
    ],
  };
}

describe('RuntimeManager state machine and CacheStorage repository', () => {
  const prevCaches = globalThis.caches;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).caches = prevCaches;
  });

  it('rejects opaque non-CORS responses and HTML gateway error pages', async () => {
    const manifest = makeTestManifest();
    const cdnSpec = manifest.assets[1];

    const opaque = {
      type: 'opaque',
      ok: false,
      status: 0,
      headers: new Headers(),
    } as unknown as Response;
    await expect(verifyAndBufferResponse(cdnSpec, opaque)).rejects.toThrow(/OPAQUE_CORS_RESPONSE/);

    const htmlFallback = new Response('<html>404</html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    await expect(verifyAndBufferResponse(cdnSpec, htmlFallback)).rejects.toThrow(
      /INVALID_CONTENT_TYPE/
    );

    const zipSpec = {
      ...cdnSpec,
      id: 'pyodide_stdlib',
      url: 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/python_stdlib.zip',
      kind: 'data' as const,
      expectedContentType: 'zip',
    };
    const wasmTypedZip = new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
      status: 200,
      headers: { 'content-type': 'application/wasm' },
    });
    const verifiedZip = await verifyAndBufferResponse(zipSpec, wasmTypedZip);
    expect(verifiedZip.bytes).toBe(4);
  });

  it('initializes with autoPrepare OFF by default and performs zero automatic binary downloads', async () => {
    const cacheMem = createMemoryCacheStorage();
    (globalThis as Record<string, unknown>).caches = cacheMem.api;
    const storage = createMemoryStorage();
    const manifest = makeTestManifest();
    const fetchSpy = vi.fn();

    const manager = new RuntimeManager({
      loadManifest: async () => manifest,
      storage,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      getEngineStatus: () => 'idle',
      subscribeEngine: () => () => undefined,
      resetEngine: async () => undefined,
    });

    const snap = await manager.initialize();
    expect(snap.autoPrepare).toBe(false);
    expect(snap.cacheState).toBe('not-prepared');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('prepares, verifies SHA-256 + CORS, promotes atomically, reconciles eviction, and preserves non-runtime caches on clear', async () => {
    const cacheMem = createMemoryCacheStorage();
    // Seed an unrelated shell cache that must NEVER be touched by clearCache/promotion
    const shellBucket = await cacheMem.api.open('tm-youtube-shell-v5');
    await shellBucket.put('/offline.html', new Response('<h1>offline</h1>'));

    (globalThis as Record<string, unknown>).caches = cacheMem.api;
    const storage = createMemoryStorage();
    const manifest = makeTestManifest();

    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      const target = typeof url === 'string' ? url : url.toString();
      if (target === '/vendor/yt-dlp-wasm/src/browser.mjs') {
        return new Response('export const x = 1;', {
          status: 200,
          headers: { 'content-type': 'application/javascript' },
        });
      }
      if (target.endsWith('/pyodide.mjs')) {
        return new Response('export async function loadPyodide() {}', {
          status: 200,
          headers: { 'content-type': 'application/javascript' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const manager = new RuntimeManager({
      loadManifest: async () => manifest,
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getEngineStatus: () => 'idle',
      subscribeEngine: () => () => undefined,
      resetEngine: async () => undefined,
    });

    await manager.initialize();
    const prepared = await manager.prepare();

    expect(prepared.cacheState).toBe('ready');
    expect(prepared.validRequiredCount).toBe(2);
    expect(prepared.totalRequiredCount).toBe(2);
    expect(prepared.activeNamespace).toBe(manifest.cacheNamespace);
    expect(cacheMem.store.has(`${manifest.cacheNamespace}-staging`)).toBe(false);

    // Diagnostics never leak sensitive tokens or user URLs
    const diag = manager.getDiagnosticsReport();
    expect(diag.cacheState).toBe('ready');
    expect(JSON.stringify(diag)).not.toContain('proxyKey');

    // Simulate browser CacheStorage eviction of one asset -> reconciliation catches it accurately
    cacheMem.store.get(manifest.cacheNamespace)?.delete(manifest.assets[1].url);
    const afterEvict = await manager.checkRuntime(true);
    expect(afterEvict.cacheState).toBe('partial');
    expect(afterEvict.validRequiredCount).toBe(1);

    // Clear cache deletes runtime cache only, leaving tm-youtube-shell-v5 untouched
    await manager.setAutoPrepare(false);
    const cleared = await manager.clearCache();
    expect(cleared.cacheState).toBe('not-prepared');
    expect(cacheMem.store.has('tm-youtube-shell-v5')).toBe(true);
    expect(cacheMem.store.has(manifest.cacheNamespace)).toBe(false);
  });

  it('cancels in-flight preparation cleanly without leaving corrupt staging cache', async () => {
    const cacheMem = createMemoryCacheStorage();
    (globalThis as Record<string, unknown>).caches = cacheMem.api;
    const storage = createMemoryStorage();
    const manifest = makeTestManifest();

    let abortObserved = false;
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          abortObserved = true;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const manager = new RuntimeManager({
      loadManifest: async () => manifest,
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getEngineStatus: () => 'idle',
      subscribeEngine: () => () => undefined,
      resetEngine: async () => undefined,
    });

    const p = manager.prepare();
    await new Promise((r) => setTimeout(r, 15));
    manager.cancel();
    const result = await p;

    expect(abortObserved).toBe(true);
    expect(result.cacheState).toBe('not-prepared');
    expect(result.lastError).toBeNull();
    expect(cacheMem.store.has(`${manifest.cacheNamespace}-staging`)).toBe(false);
  });
});
