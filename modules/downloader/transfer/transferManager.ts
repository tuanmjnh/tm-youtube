import { sanitizeFilename } from '@/lib/formatters';
import { db, type DownloadJobRecord, type TrackRecord } from '@/storage/db/mediaDb';
import {
  deleteOpfsFile,
  exportOpfsFileToDevice,
  getStorageSummary,
  isOpfsSupported,
  listOpfsTempSegmentIndices,
  mergeOpfsTempSegmentsToFile,
  openOpfsTempSegmentWritable,
  openOpfsWritable,
  removeOpfsTempJobDir,
} from '@/storage/opfs/opfsStorage';
import {
  assertNetworkModeAllowsUrl,
  getDownloadNetworkMode,
  isClientOnlyNetworkMode,
  isServerAssistedConfigured,
} from '../policies/networkMode';
import { redactErrorMessage } from '../domain/urlClassifier';
import { evaluateSourcePolicy } from '../policies/policyRegistry';
import { resolveHlsSegments } from '../providers/hlsProvider';
import {
  detectRuntimeCapabilities,
  evaluateTranscodeGuardrail,
  type RuntimeCapabilities,
} from '../workers/extractorCapabilities';
import type {
  DownloadJobCapabilities,
  MediaFormatDescriptor,
  MediaSourceDescriptor,
} from '../domain/types';

export interface ActiveTransferMetrics {
  speedBytesPerSec: number;
  etaSeconds?: number;
}

const activeControllers = new Map<string, AbortController>();
// Jobs handed to a transfer but not yet registered in activeControllers.
const starting = new Set<string>();
const activeMetrics = new Map<string, ActiveTransferMetrics>();
const listeners = new Set<() => void>();

let wakeLockSentinel: WakeLockSentinel | null = null;
let wakeLockPreferred = false;

const MAX_CONCURRENT_STORAGE_KEY = 'tm-youtube-download-concurrency';
const DEFAULT_MAX_CONCURRENT = 1;

function readStoredConcurrency(): number {
  if (typeof window === 'undefined') return DEFAULT_MAX_CONCURRENT;
  try {
    const stored = Number(window.localStorage.getItem(MAX_CONCURRENT_STORAGE_KEY));
    return Number.isFinite(stored) && stored >= 1
      ? Math.min(10, Math.floor(stored))
      : DEFAULT_MAX_CONCURRENT;
  } catch {
    return DEFAULT_MAX_CONCURRENT;
  }
}

let maxConcurrent = readStoredConcurrency();

/** Parse multi-line batch links: trims whitespace, skips blank/# lines, and deduplicates preserving order. */
export function parseBatchUrls(raw: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      urls.push(trimmed);
    }
  }
  return urls;
}

/** How many transfers the queue may run at once (1–10). */
export function getMaxConcurrentDownloads(): number {
  return maxConcurrent;
}

export function setMaxConcurrentDownloads(value: number): void {
  const next = Math.floor(Number(value));
  maxConcurrent = Number.isFinite(next)
    ? Math.min(10, Math.max(1, next))
    : DEFAULT_MAX_CONCURRENT;
  try {
    window.localStorage.setItem(MAX_CONCURRENT_STORAGE_KEY, String(maxConcurrent));
  } catch {
    // Storage may be unavailable in private mode; the in-memory value still applies.
  }
  emitChange();
  void pumpQueue();
}

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeTransferUpdates(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Lets other transfer owners (the Android device downloader) refresh the queue UI. */
export function notifyTransfersChanged(): void {
  emitChange();
}

export function getActiveMetrics(jobId: string): ActiveTransferMetrics | undefined {
  return activeMetrics.get(jobId);
}

export async function setWakeLockPreference(enabled: boolean): Promise<boolean> {
  wakeLockPreferred = enabled;
  if (!enabled && wakeLockSentinel) {
    await wakeLockSentinel.release().catch(() => undefined);
    wakeLockSentinel = null;
    return false;
  }
  return enabled;
}

async function acquireWakeLockIfNeeded() {
  if (!wakeLockPreferred || wakeLockSentinel || typeof navigator === 'undefined') return;
  if ('wakeLock' in navigator && document.visibilityState === 'visible') {
    try {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch {
      // Ignore if battery saver or OS denies Wake Lock
    }
  }
}

async function releaseWakeLockIfIdle() {
  if (activeControllers.size === 0 && wakeLockSentinel) {
    await wakeLockSentinel.release().catch(() => undefined);
    wakeLockSentinel = null;
  }
}

export function getDownloadJobCapabilities(job: DownloadJobRecord): DownloadJobCapabilities {
  const isDownloading = job.status === 'downloading' || job.status === 'merging';
  const isPausedOrInterrupted = job.status === 'paused' || job.status === 'failed' || job.status === 'canceled';
  const isCompleted = job.status === 'completed';

  return {
    // yt-dlp-wasm has no abort API, so pausing a client job only discards the finished buffer.
    canPause: isDownloading && job.engine !== 'client',
    canResume: (isPausedOrInterrupted || job.status === 'queued' || job.status === 'ready') && !isCompleted,
    canCancel: isDownloading || job.status === 'queued' || job.status === 'paused',
    canRetry: job.status === 'failed' || job.status === 'canceled',
    canExport: isCompleted && Boolean(job.opfsKey),
    canDeleteFile: Boolean(job.opfsKey) || isCompleted,
  };
}

export async function reconcileInterruptedJobs(): Promise<void> {
  const all = await db.downloadJobs.toArray();
  const now = Date.now();
  for (const job of all) {
    if (job.status === 'downloading' || job.status === 'merging' || job.status === 'inspecting') {
      if (!activeControllers.has(job.id)) {
        await db.downloadJobs.update(job.id, {
          status: 'paused',
          lastErrorCode: 'INTERRUPTED_BY_RELOAD',
          lastErrorMessage:
            job.engine === 'client'
              ? 'In-browser download stopped when the app closed. Resume restarts it.'
              : 'Transfer paused when app closed. Resume to continue.',
          updatedAt: now,
        });
      }
    }
  }
}

export async function createDownloadJob(
  source: MediaSourceDescriptor,
  format: MediaFormatDescriptor
): Promise<DownloadJobRecord> {
  const policy = evaluateSourcePolicy(format.directUrl || source.canonicalUrl);
  if (!policy.allowed) {
    throw new Error(policy.message);
  }
  if (!source.capabilities.canDownload) {
    throw new Error(source.policy.reasonMessage || 'Source does not permit downloading.');
  }

  let resolvedSegments = format.segmentUrls;
  if (
    !resolvedSegments &&
    source.transport === 'hls' &&
    format.directUrl &&
    format.directUrl.toLowerCase().includes('.m3u8')
  ) {
    resolvedSegments = await resolveHlsSegments(format.directUrl);
    if (resolvedSegments.length === 0) {
      throw new Error('No downloadable VOD segments found in the selected HLS variant.');
    }
  }

  const now = Date.now();
  const id = `job_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const ext = format.container ? `.${format.container}` : '';
  const preferredName = format.suggestedFilename || `${source.title}${ext}`;
  const outputName = sanitizeFilename(preferredName, `download_${now}${ext}`);

  // yt-dlp in the browser keeps the bytes on the device; the server route is only
  // allowed in server-assisted mode when configured, never as a silent default.
  const engine = source.providerId === 'yt-dlp' ? (source.engine ?? 'server') : undefined;
  if (engine === 'server') {
    if (isClientOnlyNetworkMode()) {
      throw new Error(
        'SERVER_ASSISTED_DISABLED: Server-assisted downloads are off in Client-only mode. Enable Server-assisted mode in Downloads → Network to use the server extractor.'
      );
    }
    if (!isServerAssistedConfigured()) {
      throw new Error(
        'SERVER_ASSISTED_UNCONFIGURED: This build has no server-assisted API configured.'
      );
    }
  }
  const sourceUrl =
    source.providerId === 'yt-dlp'
      ? engine === 'client'
        ? source.canonicalUrl
        : `/api/downloader/fetch?url=${encodeURIComponent(source.canonicalUrl)}&format=${encodeURIComponent(format.id)}`
      : format.directUrl || source.canonicalUrl;

  assertNetworkModeAllowsUrl(sourceUrl);

  const job: DownloadJobRecord = {
    id,
    sourceUrl,
    providerId: source.providerId,
    engine,
    sourceTitle: source.title,
    formatId: format.id,
    formatLabel: format.label,
    outputName,
    outputMimeType: format.mimeType,
    creator: source.creator,
    thumbnailUrl: source.thumbnailUrl,
    durationSeconds: source.durationSeconds,
    audioOnly: Boolean(format.audioCodec && !format.videoCodec),
    status: 'queued',
    bytesDownloaded: 0,
    totalBytes: format.fileSizeBytes,
    progressRatio: 0,
    createdAt: now,
    updatedAt: now,
    opfsKey: `${id}_${outputName}`,
    resumeData: resolvedSegments
      ? { segmentIndex: 0, segmentUrls: resolvedSegments, acceptsRanges: false }
      : source.providerId === 'yt-dlp'
        ? // A server-side yt-dlp job restarts from zero on any request; a client job runs in one pass.
          { acceptsRanges: false, nextByteOffset: 0 }
        : { nextByteOffset: 0, acceptsRanges: source.capabilities.canResume },
  };

  await db.downloadJobs.put(job);
  emitChange();
  return job;
}

export interface HttpResumePlan {
  offset: number;
  totalBytes?: number;
  acceptsRanges: boolean;
  etag?: string;
  lastModified?: string;
}

export function resolveHttpResumePlan(params: {
  requestedOffset: number;
  status: number;
  etag?: string | null;
  lastModified?: string | null;
  previousEtag?: string | null;
  previousLastModified?: string | null;
  acceptRanges?: string | null;
  contentRange?: string | null;
  contentLength?: string | null;
  previousTotalBytes?: number;
}): HttpResumePlan {
  const etag = params.etag ?? undefined;
  const lastModified = params.lastModified ?? undefined;
  const acceptsRanges =
    params.status === 206 || Boolean(params.acceptRanges?.toLowerCase().includes('bytes'));

  let offset =
    params.requestedOffset > 0 && params.status === 206
      ? params.requestedOffset
      : 0;
  let totalBytes = params.previousTotalBytes;

  // Never append 206 chunks if the server's validator changed or vanished.
  if (offset > 0) {
    if (params.previousEtag) {
      if (!etag || etag !== params.previousEtag) {
        offset = 0;
      }
    } else if (params.previousLastModified) {
      if (!lastModified || lastModified !== params.previousLastModified) {
        offset = 0;
      }
    }
  }

  if (params.status === 206 && params.contentRange) {
    const rangeMatch = params.contentRange.match(
      /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i
    );
    if (rangeMatch) {
      const rangeStart = Number(rangeMatch[1]);
      if (rangeStart !== offset) {
        offset = 0;
      }
      if (rangeMatch[3] !== '*') {
        totalBytes = Number(rangeMatch[3]);
      }
    }
  } else if (params.status === 200) {
    if (params.contentLength && /^\d+$/.test(params.contentLength)) {
      totalBytes = Number(params.contentLength);
    }
  }

  return { offset, totalBytes, acceptsRanges, etag, lastModified };
}

// A canceled/paused job or a full disk must not be retried elsewhere.
export function shouldFallbackToServer(err: unknown): boolean {
  return !(err instanceof DOMException && (err.name === 'AbortError' || err.name === 'QuotaExceededError'));
}

/**
 * yt-dlp-wasm returns the finished file as one buffer before OPFS sees it, so an
 * oversized client job is an OOM risk; those jobs go to the server route instead.
 * shortcut: the guard is only as good as the extractor's size hint — YouTube rarely
 * reports filesize for the merged best format, so those jobs still run in-tab and
 * rely on the catch-block fallback; extend to a duration×bitrate estimate if OOM
 * reports appear.
 */
export function shouldRunClientTransfer(
  job: Pick<DownloadJobRecord, 'totalBytes'>,
  capabilities: RuntimeCapabilities
): { run: boolean; maxAllowedMb: number; reason?: string } {
  const guard = evaluateTranscodeGuardrail({
    estimatedBytes: job.totalBytes ?? 0,
    capabilities,
  });
  return {
    run: guard.allowed,
    maxAllowedMb: guard.maxAllowedMb,
    reason: guard.allowed
      ? undefined
      : `File is larger than this device's ${guard.maxAllowedMb} MB in-browser limit.`,
  };
}

/** A server fallback needs both a retryable error and server-assisted mode. */
export function isServerFallbackAllowed(
  err: unknown,
  mode: ReturnType<typeof getDownloadNetworkMode> = getDownloadNetworkMode()
): boolean {
  return mode === 'server-assisted' && shouldFallbackToServer(err);
}

/** A client job's sourceUrl is the canonical URL; the server route needs its own query form. */
async function switchJobToServer(job: DownloadJobRecord) {
  await db.downloadJobs.update(job.id, {
    engine: 'server',
    sourceUrl: `/api/downloader/fetch?url=${encodeURIComponent(job.sourceUrl)}&format=${encodeURIComponent(job.formatId)}`,
    resumeData: { acceptsRanges: false, nextByteOffset: 0 },
    updatedAt: Date.now(),
  });
}

async function markTransferError(jobId: string, err: unknown) {
  if (err instanceof DOMException && err.name === 'AbortError') {
    const current = await db.downloadJobs.get(jobId);
    if (current && current.status !== 'canceled') {
      await db.downloadJobs.update(jobId, { status: 'paused', updatedAt: Date.now() });
    }
  } else if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    await db.downloadJobs.update(jobId, {
      status: 'failed',
      lastErrorCode: 'INSUFFICIENT_STORAGE',
      lastErrorMessage: 'Browser storage quota exceeded. Free up space in Settings → Storage.',
      updatedAt: Date.now(),
    });
  } else {
    const rawMessage = err instanceof Error ? err.message : 'Download failed';
    const message = redactErrorMessage(rawMessage);
    let errorCode = 'TRANSFER_FAILED';
    if (rawMessage.startsWith('SERVER_ASSISTED_DISABLED')) {
      errorCode = 'SERVER_ASSISTED_DISABLED';
    } else if (rawMessage.startsWith('SERVER_ASSISTED_UNCONFIGURED')) {
      errorCode = 'SERVER_ASSISTED_UNCONFIGURED';
    } else if (/Failed to fetch|NetworkError|Load failed/i.test(rawMessage)) {
      errorCode = 'CORS_OR_NETWORK_RESTRICTION';
    } else if (/HTTP 401|HTTP 403/i.test(rawMessage)) {
      errorCode = 'ACCESS_DENIED';
    } else if (/HTTP 404/i.test(rawMessage)) {
      errorCode = 'SOURCE_NOT_FOUND';
    } else if (/timed? ?out/i.test(rawMessage)) {
      errorCode = 'TRANSFER_TIMEOUT';
    }
    await db.downloadJobs.update(jobId, {
      status: 'failed',
      lastErrorCode: errorCode,
      lastErrorMessage: message,
      updatedAt: Date.now(),
    });
  }
}

/**
 * yt-dlp runs in the browser (Pyodide + ffmpeg.wasm), so the bytes never leave the
 * device. They arrive as one buffer, so progress is reported but cannot be chunked.
 */
async function runClientYtDlpTransfer(job: DownloadJobRecord): Promise<void> {
  if (!isOpfsSupported()) {
    await db.downloadJobs.update(job.id, {
      status: 'failed',
      lastErrorCode: 'OPFS_UNSUPPORTED',
      lastErrorMessage: 'Origin Private File System (OPFS) is unavailable in this browser context.',
      updatedAt: Date.now(),
    });
    emitChange();
    return;
  }

  const guard = shouldRunClientTransfer(job, detectRuntimeCapabilities());
  if (!guard.run) {
    if (isClientOnlyNetworkMode() || !isServerAssistedConfigured()) {
      await db.downloadJobs.update(job.id, {
        status: 'failed',
        lastErrorCode: 'CLIENT_MEMORY_LIMIT',
        lastErrorMessage: `${guard.reason} Client-only mode does not hand the job to a server.`,
        updatedAt: Date.now(),
      });
      emitChange();
      return;
    }
    await switchJobToServer(job);
    emitChange();
    void pumpQueue();
    return;
  }

  const controller = new AbortController();
  activeControllers.set(job.id, controller);
  await acquireWakeLockIfNeeded();
  const opfsKey = job.opfsKey || `${job.id}_${job.outputName}`;

  let fallbackToServer = false;
  try {
    await db.downloadJobs.update(job.id, {
      status: 'downloading',
      lastErrorCode: undefined,
      lastErrorMessage: undefined,
      updatedAt: Date.now(),
    });
    emitChange();

    const { downloadInBrowser } = await import('../extractors/ytDlpClient');

    let lastPersist = 0;
    let totalBytes = job.totalBytes;
    const files = await downloadInBrowser(job.sourceUrl, job.formatId, (p) => {
      // A canceled job must not be flipped back to 'downloading' by a late progress event.
      if (controller.signal.aborted) return;
      const now = Date.now();
      if (now - lastPersist < 350 && !p.merging) return;
      lastPersist = now;
      totalBytes = p.totalBytes ?? totalBytes;
      if (p.speedBytesPerSec) {
        activeMetrics.set(job.id, { speedBytesPerSec: p.speedBytesPerSec });
      }
      void db.downloadJobs
        .update(job.id, {
          status: p.merging ? 'merging' : 'downloading',
          // Merge progress reports 0 bytes; keep the last real count.
          bytesDownloaded: p.bytesDownloaded || job.bytesDownloaded,
          totalBytes,
          progressRatio: p.totalBytes ? Math.min(p.bytesDownloaded / p.totalBytes, 0.95) : undefined,
          updatedAt: now,
        })
        .then(emitChange);
    });

    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

    // shortcut: yt-dlp-wasm has no abort API, so cancel/pause only discards the result
    // after the download finishes. Stream into OPFS chunk by chunk if that becomes a problem.

    const file = files[0];
    if (!file || file.data.byteLength === 0) {
      throw new Error('yt-dlp finished without producing a file.');
    }

    await db.downloadJobs.update(job.id, { status: 'merging', progressRatio: 0.98, updatedAt: Date.now() });
    emitChange();

    const writable = await openOpfsWritable(opfsKey);
    try {
      await writable.write(file.data);
      await writable.close();
    } catch (err) {
      await writable.abort().catch(() => undefined);
      throw err;
    }

    await finalizeJob(
      { ...job, outputMimeType: file.mimeType || job.outputMimeType, outputName: file.name || job.outputName },
      opfsKey,
      file.data.byteLength,
      file.data.byteLength
    );
  } catch (err) {
    // The in-tab engine can die on a blocked proxy or a huge file; hand the job to the
    // server route once instead of failing it.
    if (
      !controller.signal.aborted &&
      isServerAssistedConfigured() &&
      isServerFallbackAllowed(err)
    ) {
      console.warn('yt-dlp in-browser download failed, retrying on the server:', err);
      await switchJobToServer(job);
      fallbackToServer = true;
    } else {
      await markTransferError(job.id, err);
    }
  } finally {
    activeControllers.delete(job.id);
    activeMetrics.delete(job.id);
    const latest = await db.downloadJobs.get(job.id).catch(() => undefined);
    if (latest?.status === 'canceled') {
      await removeOpfsTempJobDir(job.id);
    }
    await releaseWakeLockIfIdle();
    emitChange();
    void pumpQueue();
  }

  // Started after cleanup so this job id owns exactly one active controller.
  if (fallbackToServer) {
    const fallbackJob = await db.downloadJobs.get(job.id).catch(() => undefined);
    if (fallbackJob) void runProgressiveTransfer(fallbackJob);
  }
}

async function runProgressiveTransfer(job: DownloadJobRecord, segmentUrls?: string[]): Promise<void> {
  if (job.providerId === 'yt-dlp' && job.engine === 'client') {
    return runClientYtDlpTransfer(job);
  }

  try {
    assertNetworkModeAllowsUrl(job.sourceUrl);
  } catch (err) {
    await markTransferError(job.id, err);
    emitChange();
    return;
  }

  if (!isOpfsSupported()) {
    await db.downloadJobs.update(job.id, {
      status: 'failed',
      lastErrorCode: 'OPFS_UNSUPPORTED',
      lastErrorMessage: 'Origin Private File System (OPFS) is unavailable in this browser context.',
      updatedAt: Date.now(),
    });
    emitChange();
    return;
  }

  const controller = new AbortController();
  activeControllers.set(job.id, controller);
  await acquireWakeLockIfNeeded();

  try {
    // Check approximate storage headroom when totalBytes is known
    if (job.totalBytes && job.totalBytes > 0) {
      const storage = await getStorageSummary();
      if (storage.quotaBytes > 0) {
        const remaining = storage.quotaBytes - storage.usageBytes;
        if (job.totalBytes - job.bytesDownloaded > remaining) {
          throw new DOMException('Not enough browser storage quota available.', 'QuotaExceededError');
        }
      }
    }

    await db.downloadJobs.update(job.id, {
      status: 'downloading',
      lastErrorCode: undefined,
      lastErrorMessage: undefined,
      updatedAt: Date.now(),
    });
    emitChange();

    const opfsKey = job.opfsKey || `${job.id}_${job.outputName}`;

    const activeSegments =
      segmentUrls && segmentUrls.length > 0 ? segmentUrls : job.resumeData?.segmentUrls;
    if (activeSegments && activeSegments.length > 0) {
      // Non-DRM HLS segment-by-segment staging in per-job OPFS temp directory
      const savedIndex = job.resumeData?.segmentIndex ?? 0;
      const existingOnDisk = await listOpfsTempSegmentIndices(job.id);
      let bytesDownloaded = savedIndex > 0 ? job.bytesDownloaded : 0;
      let lastPersist = Date.now();
      let windowBytes = 0;
      let windowStart = Date.now();

      for (let i = 0; i < activeSegments.length; i++) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        // Skip segments already committed on disk before saved checkpoint
        if (i < savedIndex && existingOnDisk.has(i)) {
          continue;
        }

        const segWritable = await openOpfsTempSegmentWritable(job.id, i);
        try {
          const segRes = await fetch(activeSegments[i], {
            mode: 'cors',
            signal: controller.signal,
          });
          if (!segRes.ok || !segRes.body) {
            throw new Error(`Segment ${i + 1} failed with HTTP ${segRes.status}`);
          }
          const reader = segRes.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              await segWritable.write(value);
              bytesDownloaded += value.byteLength;
              windowBytes += value.byteLength;
            }
          }
          await segWritable.close();
        } catch (err) {
          await segWritable.abort().catch(() => undefined);
          throw err;
        }

        const now = Date.now();
        if (now - lastPersist >= 350 || i === activeSegments.length - 1) {
          const elapsedSec = Math.max((now - windowStart) / 1000, 0.25);
          const speed = windowBytes / elapsedSec;
          activeMetrics.set(job.id, { speedBytesPerSec: speed });
          const ratio = (i + 1) / activeSegments.length;
          await db.downloadJobs.update(job.id, {
            bytesDownloaded,
            progressRatio: ratio * 0.95,
            updatedAt: now,
            resumeData: {
              segmentIndex: i + 1,
              segmentUrls: activeSegments,
              nextByteOffset: bytesDownloaded,
              acceptsRanges: false,
            },
          });
          emitChange();
          lastPersist = now;
          windowBytes = 0;
          windowStart = now;
        }
      }

      await db.downloadJobs.update(job.id, {
        status: 'merging',
        progressRatio: 0.98,
        updatedAt: Date.now(),
      });
      emitChange();

      const mergedBytes = await mergeOpfsTempSegmentsToFile(
        job.id,
        opfsKey,
        activeSegments.length,
        controller.signal
      );

      await finalizeJob(job, opfsKey, mergedBytes);
      return;
    }

    // Direct progressive HTTP(S) stream with Range + If-Range validation
    const requestedOffset =
      job.bytesDownloaded > 0 && job.resumeData?.acceptsRanges
        ? job.bytesDownloaded
        : 0;
    const headers: Record<string, string> = {};
    if (requestedOffset > 0) {
      headers['Range'] = `bytes=${requestedOffset}-`;
      const validator = job.resumeData?.etag || job.resumeData?.lastModified;
      if (validator) {
        headers['If-Range'] = validator;
      }
    }

    const res = await fetch(job.sourceUrl, {
      method: 'GET',
      mode: 'cors',
      headers,
      signal: controller.signal,
    });

    if (!res.ok && res.status !== 206) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
    }

    if (!res.body) {
      throw new Error('ReadableStream not available on response.');
    }

    const { offset, totalBytes, acceptsRanges, etag, lastModified } =
      resolveHttpResumePlan({
        requestedOffset,
        status: res.status,
        etag: res.headers.get('etag'),
        lastModified: res.headers.get('last-modified'),
        previousEtag: job.resumeData?.etag,
        previousLastModified: job.resumeData?.lastModified,
        acceptRanges: res.headers.get('accept-ranges'),
        contentRange: res.headers.get('content-range'),
        contentLength: res.headers.get('content-length'),
        previousTotalBytes: job.totalBytes,
      });

    const writable = await openOpfsWritable(opfsKey, { appendFromOffset: offset });
    const reader = res.body.getReader();

    let bytesDownloaded = offset;
    let lastPersist = Date.now();
    let windowBytes = 0;
    let windowStart = Date.now();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          await writable.write(value);
          bytesDownloaded += value.byteLength;
          windowBytes += value.byteLength;

          const now = Date.now();
          if (now - lastPersist >= 350) {
            const elapsedSec = Math.max((now - windowStart) / 1000, 0.25);
            const speed = windowBytes / elapsedSec;
            const remainingBytes = totalBytes ? Math.max(totalBytes - bytesDownloaded, 0) : undefined;
            const etaSeconds =
              remainingBytes !== undefined && speed > 0 ? Math.ceil(remainingBytes / speed) : undefined;

            activeMetrics.set(job.id, { speedBytesPerSec: speed, etaSeconds });

            await db.downloadJobs.update(job.id, {
              bytesDownloaded,
              totalBytes,
              progressRatio: totalBytes ? Math.min(bytesDownloaded / totalBytes, 1) : undefined,
              updatedAt: now,
              resumeData: {
                etag,
                lastModified,
                acceptsRanges,
                nextByteOffset: bytesDownloaded,
              },
            });
            emitChange();
            lastPersist = now;
            windowBytes = 0;
            windowStart = now;
          }
        }
      }
      await writable.close();
    } catch (err) {
      await writable.abort().catch(() => undefined);
      throw err;
    }

    await finalizeJob(job, opfsKey, bytesDownloaded, totalBytes);
  } catch (err) {
    await markTransferError(job.id, err);
  } finally {
    activeControllers.delete(job.id);
    activeMetrics.delete(job.id);
    const latest = await db.downloadJobs.get(job.id).catch(() => undefined);
    if (latest?.status === 'canceled') {
      await removeOpfsTempJobDir(job.id);
    }
    await releaseWakeLockIfIdle();
    emitChange();
    void pumpQueue();
  }
}

/** An audio-only download becomes a Music library track, whatever container it landed in. */
export function isAudioDownload(job: Pick<DownloadJobRecord, 'audioOnly' | 'outputMimeType' | 'outputName'>): boolean {
  return (
    Boolean(job.audioOnly) ||
    Boolean(job.outputMimeType?.startsWith('audio/')) ||
    /\.(mp3|m4a|aac|ogg|opus|wav|flac|weba)$/i.test(job.outputName)
  );
}

async function putAudioTrack(job: DownloadJobRecord, opfsKey: string, fileSizeBytes: number) {
  // yt-dlp names audio-only tracks .webm/.mkv, which the MIME table labels as video.
  const mimeType = (job.outputMimeType || 'audio/mpeg').replace(/^video\//, 'audio/');
  await db.tracks.put({
    id: `trk_${job.id}`,
    title: job.sourceTitle,
    artist:
      job.creator ?? (job.providerId === 'rss-podcast' ? 'Podcast Episode' : 'Downloaded Audio'),
    artworkUrl: job.thumbnailUrl,
    durationSeconds: job.durationSeconds,
    mimeType,
    sourceType: 'opfs-file',
    sourceProviderId: job.providerId,
    opfsKey,
    fileSizeBytes,
    rights: 'user-owned',
    createdAt: Date.now(),
  });
}

/** Audio downloads become Music tracks; video downloads stay files only. */
export function shouldCreateAudioTrack(
  job: Pick<DownloadJobRecord, 'audioOnly' | 'outputMimeType' | 'outputName' | 'sourceUrl'>
): boolean {
  return isAudioDownload(job);
}

/** Audio jobs saved before the track fix have no library track; make one on demand. */
export async function ensureAudioTrack(job: DownloadJobRecord): Promise<TrackRecord | undefined> {
  if (!shouldCreateAudioTrack(job) || !job.opfsKey) return undefined;
  const id = `trk_${job.id}`;
  const existing = await db.tracks.get(id);
  if (existing) return existing;
  await putAudioTrack(job, job.opfsKey, job.bytesDownloaded);
  return db.tracks.get(id);
}

async function finalizeJob(
  job: DownloadJobRecord,
  opfsKey: string,
  bytesDownloaded: number,
  totalBytes?: number
) {
  const now = Date.now();
  await db.downloadJobs.update(job.id, {
    status: 'completed',
    bytesDownloaded,
    totalBytes: totalBytes ?? bytesDownloaded,
    progressRatio: 1,
    opfsKey,
    updatedAt: now,
  });

  // Add completed audio/video OPFS files to the local Library automatically
  if (shouldCreateAudioTrack(job)) {
    await putAudioTrack(job, opfsKey, bytesDownloaded);
  }
}

/**
 * Starts queued jobs up to the concurrency limit. Safe to call repeatedly: a job whose
 * controller is already registered is skipped, so two quick calls cannot double-start it.
 */
async function pumpQueue(): Promise<void> {
  try {
    const queued = (await db.downloadJobs.where('status').equals('queued').toArray()).sort(
      (a, b) => a.createdAt - b.createdAt
    );
    for (const job of queued) {
      if (activeControllers.size + starting.size >= maxConcurrent) break;
      if (activeControllers.has(job.id) || starting.has(job.id)) continue;
      // Reserve the slot before the async attach registers its controller, so two
      // pumps in the same tick cannot start more jobs than the limit.
      starting.add(job.id);
      void runProgressiveTransfer(job, job.resumeData?.segmentUrls).finally(() => {
        starting.delete(job.id);
      });
    }
  } catch {
    // IndexedDB unavailable: queued jobs stay queued and retry when the user presses resume.
  }
}

export async function startDownload(jobId: string): Promise<void> {
  const job = await db.downloadJobs.get(jobId);
  if (!job) return;
  if (activeControllers.has(jobId)) return;
  await pumpQueue();
}

export async function pauseDownload(jobId: string): Promise<void> {
  const controller = activeControllers.get(jobId);
  await db.downloadJobs.update(jobId, {
    status: 'paused',
    updatedAt: Date.now(),
  });
  if (controller) {
    controller.abort();
  }
  emitChange();
}

export async function cancelDownload(jobId: string): Promise<void> {
  const controller = activeControllers.get(jobId);
  await db.downloadJobs.update(jobId, {
    status: 'canceled',
    updatedAt: Date.now(),
  });
  if (controller) {
    controller.abort();
  } else {
    await removeOpfsTempJobDir(jobId);
  }
  emitChange();
}

export async function retryDownload(jobId: string): Promise<void> {
  const job = await db.downloadJobs.get(jobId);
  if (!job) return;
  await db.downloadJobs.update(jobId, {
    status: 'queued',
    lastErrorCode: undefined,
    lastErrorMessage: undefined,
    updatedAt: Date.now(),
  });
  emitChange();
  void startDownload(jobId);
}

export async function exportDownloadToDevice(jobId: string): Promise<'saved-picker' | 'downloaded-blob' | 'not-found'> {
  const job = await db.downloadJobs.get(jobId);
  if (!job || !job.opfsKey) return 'not-found';
  const result = await exportOpfsFileToDevice(job.opfsKey, job.outputName, job.outputMimeType);
  if (result !== 'not-found') {
    await db.downloadJobs.update(jobId, {
      exportedToDevice: true,
      updatedAt: Date.now(),
    });
    emitChange();
  }
  return result;
}

export async function deleteDownloadFileAndRecord(jobId: string, deleteFileBytes = true): Promise<void> {
  const controller = activeControllers.get(jobId);
  if (controller) controller.abort();
  const job = await db.downloadJobs.get(jobId);
  if (job?.opfsKey && deleteFileBytes) {
    await deleteOpfsFile(job.opfsKey);
    await removeOpfsTempJobDir(jobId);
    // A playlist row pointing at a deleted track renders as a silent gap in the playlist.
    await db.playlistItems
      .where('trackId')
      .equals(`trk_${job.id}`)
      .delete()
      .catch(() => undefined);
    await db.tracks.delete(`trk_${job.id}`).catch(() => undefined);
  }
  await db.downloadJobs.delete(jobId);
  emitChange();
}

export async function pauseAllDownloads(): Promise<number> {
  const all = await db.downloadJobs.toArray();
  const now = Date.now();
  let count = 0;
  for (const job of all) {
    if (
      job.status === 'downloading' ||
      job.status === 'merging' ||
      job.status === 'queued' ||
      job.status === 'inspecting'
    ) {
      const controller = activeControllers.get(job.id);
      await db.downloadJobs.update(job.id, { status: 'paused', updatedAt: now });
      controller?.abort();
      count += 1;
    }
  }
  emitChange();
  return count;
}

export async function resumeAllDownloads(): Promise<number> {
  const all = await db.downloadJobs.toArray();
  const now = Date.now();
  let count = 0;
  for (const job of all) {
    if (job.status === 'paused') {
      await db.downloadJobs.update(job.id, {
        status: 'queued',
        lastErrorCode: undefined,
        lastErrorMessage: undefined,
        updatedAt: now,
      });
      count += 1;
    }
  }
  emitChange();
  if (count > 0) {
    void pumpQueue();
  }
  return count;
}

export async function retryFailedDownloads(): Promise<number> {
  const all = await db.downloadJobs.toArray();
  const now = Date.now();
  let count = 0;
  for (const job of all) {
    if (job.status === 'failed' || job.status === 'canceled') {
      await db.downloadJobs.update(job.id, {
        status: 'queued',
        lastErrorCode: undefined,
        lastErrorMessage: undefined,
        updatedAt: now,
      });
      count += 1;
    }
  }
  emitChange();
  if (count > 0) {
    void pumpQueue();
  }
  return count;
}

export async function clearFailedOrCanceledDownloads(): Promise<number> {
  const all = await db.downloadJobs.toArray();
  let count = 0;
  for (const job of all) {
    if (job.status === 'failed' || job.status === 'canceled') {
      const controller = activeControllers.get(job.id);
      if (controller) controller.abort();
      await removeOpfsTempJobDir(job.id).catch(() => undefined);
      await db.downloadJobs.delete(job.id);
      count += 1;
    }
  }
  emitChange();
  return count;
}
