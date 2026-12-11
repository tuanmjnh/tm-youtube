import type { MediaSourceDescriptor } from '../domain/types';
import {
  buildYtDlpDescriptor,
  YTDLP_EXTRACT_OPTIONS,
  ytDlpDownloadOptions,
  type YtDlpInfo,
} from '../extractors/ytDlpMap';
import {
  CookieVaultError,
  getCookieJarForEngine,
  getCookieVaultRevision,
  subscribeCookieVault,
} from '@/modules/youtube/cookieVault/localCookieVault';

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
let initGeneration = 0;
let vaultBound = false;
const statusListeners = new Set<(status: ClientEngineStatus) => void>();

export type EngineOptions = Record<string, unknown>;
type EngineFactory = (options: EngineOptions) => Promise<BrowserYtDlp>;

async function defaultEngineFactory(options: EngineOptions): Promise<BrowserYtDlp> {
  const { createYtDlp } = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ ENGINE_URL
  )) as typeof import('@project516/yt-dlp-wasm');
  return (await createYtDlp(options as Parameters<typeof createYtDlp>[0])) as unknown as BrowserYtDlp;
}

let engineFactory: EngineFactory = defaultEngineFactory;

/** Test seam: initialize the engine without downloading the real WASM runtime. */
export function __setEngineFactoryForTest(factory: EngineFactory | null): void {
  engineFactory = factory ?? defaultEngineFactory;
}

export type ExtractorOutcome =
  | 'success'
  | 'auth-required'
  | 'bot-challenge'
  | 'network-error'
  | 'unsupported'
  | 'unknown';

let lastExtractorOutcome: ExtractorOutcome = 'unknown';

/** Last non-secret extractor result category for Settings; never contains cookie data. */
export function getLastExtractorOutcome(): ExtractorOutcome {
  return lastExtractorOutcome;
}

function classifyExtractorError(err: unknown): ExtractorOutcome {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('CLIENT_ENGINE_UNSUPPORTED')) return 'unsupported';
  // Bot challenges also mention "sign in"; check the challenge phrase first.
  if (/not a bot|captcha|unusual traffic/i.test(message)) return 'bot-challenge';
  if (/sign in to confirm|log ?in|login required|authentication|cookies/i.test(message)) {
    return 'auth-required';
  }
  if (/proxy|ENOTFOUND|ECONN|network|fetch failed|timed? ?out/i.test(message)) {
    return 'network-error';
  }
  return 'unknown';
}

const OUTCOME_CODES: Partial<Record<ExtractorOutcome, string>> = {
  'auth-required': 'YOUTUBE_AUTH_REQUIRED',
  'bot-challenge': 'YOUTUBE_BOT_CHALLENGE',
  'network-error': 'YOUTUBE_PROXY_UNTRUSTED_OR_UNAVAILABLE',
  unsupported: 'CLIENT_ENGINE_UNSUPPORTED',
};

function annotateExtractorError(err: unknown, outcome: ExtractorOutcome): unknown {
  const code = OUTCOME_CODES[outcome];
  if (!code) return err;
  const message = err instanceof Error ? err.message : String(err);
  if (message.startsWith(code)) return err;
  const annotated = new Error(`${code}: ${message}`);
  annotated.name = err instanceof Error ? err.name : 'Error';
  return annotated;
}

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
 * Also closes a handle whose initialization is still in flight, so a reset never
 * leaves an orphan worker behind.
 */
export async function resetClientEngine(): Promise<void> {
  initGeneration += 1;
  const handle = activeHandle;
  const pending = handlePromise;
  activeHandle = null;
  handlePromise = null;
  engineInitState = 'idle';
  lastEngineError = null;
  notifyEngineStatus();

  if (handle) {
    await handle.close().catch(() => undefined);
    return;
  }
  if (pending) {
    await pending.then((h) => h.close().catch(() => undefined)).catch(() => undefined);
  }
}

/** Vault mutations (import/lock/unlock/delete) invalidate the cached engine. */
function bindVaultToEngine(): void {
  if (vaultBound) return;
  vaultBound = true;
  subscribeCookieVault(() => {
    void resetClientEngine();
  });
}

function proxyUrl(): string {
  return new URL(CORS_PROXY ?? '/api/ytdlp-proxy', location.href).href;
}

/** Proxy origin shown in Settings; never includes credentials. */
export function getExtractionProxyHost(): string {
  const value = CORS_PROXY ?? '/api/ytdlp-proxy';
  const base = typeof location === 'undefined' ? 'https://localhost' : location.href;
  try {
    return new URL(value, base).host;
  } catch {
    return value;
  }
}

function engineOptions(cookies: string | undefined): EngineOptions {
  return {
    corsProxy: proxyUrl(),
    corsProxyKey: CORS_PROXY_KEY,
    pyodideIndexURL: PYODIDE_URL,
    ffmpegCoreURL: FFMPEG_CORE_URL,
    wheelURL: WHEEL_URL,
    ...(cookies ? { cookies } : {}),
  };
}

function getHandle(): Promise<BrowserYtDlp> {
  if (!hasJspiBrowserApis()) {
    return Promise.reject(new Error('CLIENT_ENGINE_UNSUPPORTED: Browser lacks WebAssembly JSPI support.'));
  }
  bindVaultToEngine();

  if (!handlePromise) {
    engineInitState = 'loading';
    lastEngineError = null;
    notifyEngineStatus();

    const startGeneration = initGeneration;
    const pending = (async () => {
      // One retry covers a vault change racing with the ~43 MB engine start.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const attemptGeneration = initGeneration;
        const revision = getCookieVaultRevision();
        const cookies = await getCookieJarForEngine();
        const instance = await engineFactory(engineOptions(cookies));

        if (attemptGeneration !== initGeneration) {
          await instance.close().catch(() => undefined);
          // A manual reset aborts; a vault mutation resets too, so rebuild with the new jar.
          if (revision === getCookieVaultRevision()) {
            throw new Error('CLIENT_ENGINE_RESET: The engine was reset while starting.');
          }
          continue;
        }

        if (revision === getCookieVaultRevision()) {
          activeHandle = instance;
          engineInitState = 'ready';
          lastEngineError = null;
          notifyEngineStatus();
          return instance;
        }

        await instance.close().catch(() => undefined);
      }
      throw new Error(
        'COOKIE_VAULT_CHANGED: The cookie vault changed while the engine was starting. Try again.'
      );
    })();

    handlePromise = pending;
    pending.catch((err) => {
      // A reset already published the new state; do not overwrite it with a stale failure.
      if (startGeneration !== initGeneration) return;
      engineInitState = 'failed';
      lastEngineError = err instanceof Error ? err.message : String(err);
      activeHandle = null;
      if (handlePromise === pending) handlePromise = null;
      notifyEngineStatus();
    });
  }
  return handlePromise;
}

export async function extractMediaInBrowser(rawUrl: string): Promise<MediaSourceDescriptor> {
  const ytdlp = await getHandle();
  try {
    const info = await ytdlp.extractInfo(rawUrl, YTDLP_EXTRACT_OPTIONS);
    lastExtractorOutcome = 'success';
    return buildYtDlpDescriptor(info, rawUrl, 'client');
  } catch (err) {
    if (err instanceof CookieVaultError) {
      lastExtractorOutcome = 'auth-required';
      throw err;
    }
    const outcome = classifyExtractorError(err);
    lastExtractorOutcome = outcome;
    throw annotateExtractorError(err, outcome);
  }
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
