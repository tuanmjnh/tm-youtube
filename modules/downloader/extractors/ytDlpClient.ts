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

const CORS_PROXY = process.env.NEXT_PUBLIC_YTDLP_PROXY_URL;
const CORS_PROXY_KEY = process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY;
const PYODIDE_URL = process.env.NEXT_PUBLIC_YTDLP_PYODIDE_URL;
const FFMPEG_CORE_URL = process.env.NEXT_PUBLIC_YTDLP_FFMPEG_CORE_URL;
const WHEEL_URL = process.env.NEXT_PUBLIC_YTDLP_WHEEL_URL;

export interface ClientEngineProgress {
  bytesDownloaded: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  merging: boolean;
}

export type ClientEngineStatus = 'unsupported' | 'idle' | 'loading' | 'ready' | 'failed';

let handlePromise: Promise<BrowserYtDlp> | null = null;
let activeHandle: BrowserYtDlp | null = null;
let engineInitState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
let lastEngineError: string | null = null;
const statusListeners = new Set<(status: ClientEngineStatus) => void>();

function hasJspiBrowserApis(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof (WebAssembly as { Suspending?: unknown }).Suspending === 'function' &&
    typeof (WebAssembly as { promising?: unknown }).promising === 'function'
  );
}

/** Browser supports Dedicated Worker + WebAssembly JSPI required by Pyodide. */
export function hasJspiSupport(): boolean {
  return hasJspiBrowserApis();
}

/** Pyodide's fetch layer needs JSPI, so older browsers must use the server route. */
export function isClientEngineSupported(): boolean {
  return engineInitState !== 'failed' && hasJspiBrowserApis();
}

/** Read-only view for Settings; never triggers the ~43 MB engine download. */
export function getClientEngineStatus(): ClientEngineStatus {
  if (!hasJspiBrowserApis()) return 'unsupported';
  return engineInitState;
}

export function getClientEngineError(): string | null {
  return lastEngineError;
}

function notifyEngineStatus(): void {
  const status = getClientEngineStatus();
  for (const listener of statusListeners) {
    listener(status);
  }
}

export function subscribeEngineState(
  listener: (status: ClientEngineStatus) => void
): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

/**
 * Allows manual retry after a failed initialization or explicit runtime reset.
 */
export async function resetClientEngine(): Promise<void> {
  const handle = activeHandle;
  activeHandle = null;
  handlePromise = null;
  engineInitState = 'idle';
  lastEngineError = null;
  notifyEngineStatus();
  if (handle) {
    await handle.close().catch(() => undefined);
  }
}

function proxyUrl(): string {
  return new URL(CORS_PROXY ?? '/api/ytdlp-proxy', location.href).href;
}

/**
 * YouTube blocks datacenter IPs with the bot check; the operator's cookies fix that only if
 * yt-dlp itself holds them as `cookiefile`, so the server hands them over here.
 */
async function loadCookies(): Promise<string | undefined> {
  try {
    const response = await fetch('/api/ytdlp-cookies', {
      headers: CORS_PROXY_KEY ? { 'X-Ytdlp-Key': CORS_PROXY_KEY } : undefined,
      cache: 'no-store',
    });
    if (response.status !== 200) return undefined;
    const { cookies } = (await response.json()) as { cookies?: string };
    return cookies || undefined;
  } catch {
    return undefined;
  }
}

function getHandle(): Promise<BrowserYtDlp> {
  if (!hasJspiBrowserApis()) {
    return Promise.reject(new Error('CLIENT_ENGINE_UNSUPPORTED: Browser lacks WebAssembly JSPI support.'));
  }
  if (!handlePromise) {
    engineInitState = 'loading';
    lastEngineError = null;
    notifyEngineStatus();

    handlePromise = (async () => {
      const [{ createYtDlp }, cookies] = await Promise.all([
        import(/* webpackIgnore: true */ /* turbopackIgnore: true */ ENGINE_URL) as Promise<
          typeof import('@project516/yt-dlp-wasm')
        >,
        loadCookies(),
      ]);
      const instance = (await createYtDlp({
        corsProxy: proxyUrl(),
        corsProxyKey: CORS_PROXY_KEY,
        cookies,
        pyodideIndexURL: PYODIDE_URL,
        ffmpegCoreURL: FFMPEG_CORE_URL,
        wheelURL: WHEEL_URL,
      })) as unknown as BrowserYtDlp;
      activeHandle = instance;
      engineInitState = 'ready';
      lastEngineError = null;
      notifyEngineStatus();
      return instance;
    })();

    handlePromise.catch((err) => {
      engineInitState = 'failed';
      lastEngineError = err instanceof Error ? err.message : String(err);
      activeHandle = null;
      handlePromise = null;
      notifyEngineStatus();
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
