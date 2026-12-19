import type { DownloadJobRecord } from '@/storage/db/mediaDb';
import { redactUrlForDisplay } from './urlClassifier';

/** How the bytes reach the device. Shown in the queue and the details panel. */
export type DownloadMethod =
  | 'direct-browser'
  | 'client-extractor'
  | 'android-native'
  | 'server-assisted';

export function describeDownloadMethod(
  job: Pick<DownloadJobRecord, 'providerId' | 'engine'>
): DownloadMethod {
  if (job.engine === 'native') return 'android-native';
  if (job.engine === 'server') return 'server-assisted';
  if (job.providerId === 'yt-dlp') return 'client-extractor';
  return 'direct-browser';
}

export interface DownloadJobDiagnostics {
  /** Source host only. Never the full signed URL or any query secret. */
  sourceHost: string | null;
  /** Redacted source URL with query string and hash secrets removed. */
  redactedUrl: string;
  method: DownloadMethod;
  /** Server route a job would use, when it is not a direct source. */
  serverRoute: string | null;
  contentType: string | null;
  acceptsRanges: boolean;
  errorCode: string | null;
  storedInOpfs: boolean;
}

function hostFromValue(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value, 'https://placeholder.invalid');
    // Server route URLs wrap the real source in a query parameter.
    const inner = parsed.searchParams.get('url');
    if (inner) {
      try {
        return new URL(inner).host || null;
      } catch {
        return null;
      }
    }
    return parsed.host === 'placeholder.invalid' ? null : parsed.host || null;
  } catch {
    return null;
  }
}

/** Non-secret diagnostics safe to show in the UI. */
export function describeJobDiagnostics(job: DownloadJobRecord): DownloadJobDiagnostics {
  const isServerRoute = job.sourceUrl.startsWith('/api/') || job.sourceUrl.includes('/api/downloader/');
  let serverRoute: string | null = null;
  if (isServerRoute) {
    try {
      serverRoute = new URL(job.sourceUrl, 'https://placeholder.invalid').pathname;
    } catch {
      serverRoute = job.sourceUrl.split('?')[0] ?? null;
    }
  }

  return {
    sourceHost: hostFromValue(job.sourceUrl),
    redactedUrl: redactUrlForDisplay(job.sourceUrl),
    method: describeDownloadMethod(job),
    serverRoute,
    contentType: job.outputMimeType ?? null,
    acceptsRanges: Boolean(job.resumeData?.acceptsRanges),
    errorCode: job.lastErrorCode ?? null,
    storedInOpfs: Boolean(job.opfsKey),
  };
}
