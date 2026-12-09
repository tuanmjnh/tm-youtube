import type { MediaSourceDescriptor } from '../domain/types';
import {
  buildYtDlpDescriptor,
  YTDLP_EXTRACT_OPTIONS,
  ytDlpDownloadOptions,
  type YtDlpInfo,
} from '../extractors/ytDlpMap';

type YtDlpProgress = {
  type: 'download' | 'postprocessor';
  status: string;
  downloadedBytes?: number | null;
  totalBytes?: number | null;
  speed?: number | null;
};

type BrowserYtDlp = {
  extractInfo(url: string, options?: Record<string, unknown>): Promise<YtDlpInfo>;
  download(
    url: string,
    options?: Record<string, unknown>,
    download?: { onProgress?: (e: YtDlpProgress) => void }
  ): Promise<Array<{ name: string; data: Uint8Array<ArrayBuffer>; mimeType: string }>>;
  close(): Promise<void>;
};

// The engine is served from public/vendor by scripts/sync-ytdlp-vendor.mjs: bundling it
// breaks the worker's dynamic import, and a worker must be same-origin anyway.
const ENGINE_URL = '/vendor/yt-dlp-wasm/src/browser.mjs';

// Defaults to our own route, so the browser works with no configuration. Point this at a
// Cloudflare Worker (see docs) to keep the proxying off this server.
const CORS_PROXY = process.env.NEXT_PUBLIC_YTDLP_PROXY_URL;
const CORS_PROXY_KEY = process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY;

// Runtime assets (Pyodide, ffmpeg-core, the yt-dlp wheel) load from jsDelivr by default.
// Point these at cdn.jsdelivr.net/gh/<you>/<repo>@<ref>/... to serve them from your own GitHub
// repo; undefined keeps the versions the package pins. ffmpegCoreURL is a directory.
const PYODIDE_URL = process.env.NEXT_PUBLIC_YTDLP_PYODIDE_URL;
const FFMPEG_CORE_URL = process.env.NEXT_PUBLIC_YTDLP_FFMPEG_CORE_URL;
const WHEEL_URL = process.env.NEXT_PUBLIC_YTDLP_WHEEL_URL;

export interface ClientEngineProgress {
  bytesDownloaded: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  merging: boolean;
}

let handlePromise: Promise<BrowserYtDlp> | null = null;
let disabledAfterFailure = false;

/** Pyodide's fetch layer needs JSPI, so older browsers must use the server route. */
export function isClientEngineSupported(): boolean {
  return (
    !disabledAfterFailure &&
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof (WebAssembly as { Suspending?: unknown }).Suspending === 'function' &&
    typeof (WebAssembly as { promising?: unknown }).promising === 'function'
  );
}

export type ClientEngineStatus = 'unsupported' | 'idle' | 'ready' | 'failed';

/** Read-only view for Settings; calling it never starts the 43 MB engine download. */
export function getClientEngineStatus(): ClientEngineStatus {
  if (disabledAfterFailure) return 'failed';
  if (!isClientEngineSupported()) return 'unsupported';
  return handlePromise ? 'ready' : 'idle';
}

function proxyUrl(): string {
  return new URL(CORS_PROXY ?? '/api/ytdlp-proxy', location.href).href;
}

function getHandle(): Promise<BrowserYtDlp> {
  if (!handlePromise) {
    handlePromise = (async () => {
      const { createYtDlp } = (await import(
        /* webpackIgnore: true */ /* turbopackIgnore: true */ ENGINE_URL
      )) as typeof import('@project516/yt-dlp-wasm');
      return (await createYtDlp({
        corsProxy: proxyUrl(),
        corsProxyKey: CORS_PROXY_KEY,
        pyodideIndexURL: PYODIDE_URL,
        ffmpegCoreURL: FFMPEG_CORE_URL,
        wheelURL: WHEEL_URL,
      })) as unknown as BrowserYtDlp;
    })();
    handlePromise.catch(() => {
      // A 43 MB download that already failed once should not be retried on every paste.
      disabledAfterFailure = true;
      handlePromise = null;
    });
  }
  return handlePromise;
}

export async function extractMediaInBrowser(rawUrl: string): Promise<MediaSourceDescriptor> {
  const ytdlp = await getHandle();
  const info = await ytdlp.extractInfo(rawUrl, YTDLP_EXTRACT_OPTIONS);
  return buildYtDlpDescriptor(info, rawUrl, 'client');
}

/**
 * Downloads and merges with ffmpeg.wasm in the worker. The bytes arrive as one buffer;
 * the caller writes them to OPFS straight away.
 */
export async function downloadInBrowser(
  rawUrl: string,
  formatId: string,
  onProgress?: (p: ClientEngineProgress) => void
): Promise<Array<{ name: string; mimeType: string; data: Uint8Array<ArrayBuffer> }>> {
  const ytdlp = await getHandle();
  let merging = false;
  return ytdlp.download(rawUrl, ytDlpDownloadOptions(formatId), {
    onProgress: (event) => {
      if (event.type === 'postprocessor') {
        merging = event.status !== 'finished';
        onProgress?.({ bytesDownloaded: 0, merging });
        return;
      }
      onProgress?.({
        bytesDownloaded: event.downloadedBytes ?? 0,
        totalBytes: event.totalBytes ?? undefined,
        speedBytesPerSec: event.speed ?? undefined,
        merging,
      });
    },
  });
}
