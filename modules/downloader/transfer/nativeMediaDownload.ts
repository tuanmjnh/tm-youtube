import type { NativeDownloadEvent } from '@/modules/platform/platformTypes';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import { sanitizeFilename } from '@/lib/formatters';
import { db, type DownloadJobRecord } from '@/storage/db/mediaDb';
import { notifyTransfersChanged } from './transferManager';

/** Hosts whose media needs the extractor, not a plain byte copy. */
const EXTRACTOR_HOSTS = ['youtube.com', 'youtu.be', 'googlevideo.com', 'youtube-nocookie.com'];

/**
 * Device downloads run in the Android shell: the WebView cannot read cross-origin
 * media bytes, but the app itself can. The file lands in the phone's Downloads folder.
 */
export function isNativeMediaDownloadAvailable(): boolean {
  return androidNativeBridge.getCapabilities().platform === 'android-native';
}

/** True for a plain https media address the shell can copy without the extractor. */
export function isNativeDirectMediaUrl(raw: string): boolean {
  if (!isNativeMediaDownloadAvailable()) return false;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (EXTRACTOR_HOSTS.some((entry) => host === entry || host.endsWith(`.${entry}`))) return false;
  // HLS needs segment handling, so it keeps the browser path.
  if (/\.m3u8$/i.test(url.pathname)) return false;
  return true;
}

let subscribed = false;

function ensureSubscription(): void {
  if (subscribed) return;
  subscribed = true;
  androidNativeBridge.subscribeEvent<NativeDownloadEvent>('NATIVE_DOWNLOAD_PROGRESS', (event) => {
    void applyProgress(event);
  });
}

async function applyProgress(event: NativeDownloadEvent): Promise<void> {
  if (!event || typeof event.jobId !== 'string') return;
  const patch: Partial<DownloadJobRecord> = { updatedAt: Date.now() };
  if (typeof event.bytesDownloaded === 'number') patch.bytesDownloaded = event.bytesDownloaded;
  const total = typeof event.totalBytes === 'number' && event.totalBytes > 0 ? event.totalBytes : undefined;
  if (total) {
    patch.totalBytes = total;
    patch.progressRatio = Math.min((event.bytesDownloaded ?? 0) / total, 1);
  }
  if (event.status === 'completed') {
    patch.status = 'completed';
    patch.progressRatio = 1;
    patch.exportedToDevice = true;
    patch.lastErrorCode = undefined;
    patch.lastErrorMessage = undefined;
  }
  if (event.status === 'failed') {
    patch.status = 'failed';
    patch.lastErrorCode = event.errorCode ?? 'NETWORK';
    patch.lastErrorMessage = undefined;
  }
  await db.downloadJobs.update(event.jobId, patch);
  notifyTransfersChanged();
}

export interface NativeQueueResult {
  ok: boolean;
  title?: string;
  errorCode?: string;
}

/**
 * Checks the URL with the app's own network stack, records a queue entry, and
 * starts the device download. Progress arrives later as bridge events.
 */
export async function queueNativeDownload(rawUrl: string): Promise<NativeQueueResult> {
  ensureSubscription();
  const url = rawUrl.trim();

  let probe;
  try {
    probe = await androidNativeBridge.probeMediaUrl(url);
  } catch {
    return { ok: false, errorCode: 'NETWORK' };
  }

  const contentType = (probe.contentType ?? '').toLowerCase();
  if (contentType.includes('text/html')) {
    return { ok: false, errorCode: 'NOT_MEDIA' };
  }
  if (probe.status < 200 || probe.status >= 400) {
    return { ok: false, errorCode: 'HTTP_ERROR' };
  }

  const now = Date.now();
  const id = `job_${now}_${Math.random().toString(36).slice(2, 7)}`;
  let rawName = '';
  try {
    const parsed = new URL(url);
    rawName = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
  } catch {
    rawName = '';
  }
  const fallbackExt = contentType.startsWith('video/') ? '.mp4' : contentType.startsWith('audio/') ? '.mp3' : '';
  const outputName = sanitizeFilename(rawName || `media_${now}${fallbackExt}`, `media_${now}${fallbackExt}`);
  const sourceTitle = outputName.replace(/\.[^.]+$/, '');

  const job: DownloadJobRecord = {
    id,
    sourceUrl: url,
    providerId: 'direct-http',
    engine: 'native',
    sourceTitle,
    formatId: 'direct',
    formatLabel: 'Direct media',
    outputName,
    outputMimeType: probe.contentType ?? undefined,
    status: 'downloading',
    bytesDownloaded: 0,
    totalBytes: probe.contentLength ?? undefined,
    progressRatio: 0,
    createdAt: now,
    updatedAt: now,
    resumeData: { acceptsRanges: Boolean(probe.acceptRanges), nextByteOffset: 0 },
  };
  await db.downloadJobs.put(job);
  notifyTransfersChanged();

  try {
    await androidNativeBridge.downloadMediaUrl({ url, fileName: outputName, jobId: id });
  } catch {
    await db.downloadJobs.update(id, {
      status: 'failed',
      lastErrorCode: 'START_FAILED',
      updatedAt: Date.now(),
    });
    notifyTransfersChanged();
    return { ok: false, errorCode: 'START_FAILED' };
  }

  return { ok: true, title: sourceTitle };
}
