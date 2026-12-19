import type { MediaSourceDescriptor } from '../domain/types';
import { assertNetworkModeAllowsUrl, isClientOnlyNetworkMode } from '../policies/networkMode';
import { normalizeApiBaseUrl } from '@/modules/platform/api/runtimeConfig';
import {
  buildYtDlpDescriptor,
  YTDLP_EXTRACT_OPTIONS,
  ytDlpDownloadOptions,
  type YtDlpInfo,
} from '../extractors/ytDlpMap';
import {
  androidNativeBridge,
  BridgeProtocolError,
} from '@/modules/platform/androidNativeBridge';
import type {
  NativeCredentialVaultStatus,
  PlatformCapabilities,
} from '@/modules/platform/platformTypes';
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
// Native vault revision used to build the current engine handle (null = no native vault).
let activeCredentialRevision: number | null = null;
let lastNativeRevision: number | null = null;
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
  activeCredentialRevision = null;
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

/**
 * Vault mutations (import/replace/unlock/lock/auto-lock/delete) invalidate the cached engine.
 * Inside the APK the native vault is the only credential source, so its revision is watched too.
 */
function bindVaultToEngine(): void {
  if (vaultBound) return;
  vaultBound = true;
  subscribeCookieVault(() => {
    void resetClientEngine();
  });
  androidNativeBridge.subscribeEvent<NativeCredentialVaultStatus>(
    'NATIVE_VAULT_STATUS_CHANGED',
    (status) => {
      const revision = typeof status?.revision === 'number' ? status.revision : null;
      if (revision === null) return;
      const previous = lastNativeRevision;
      lastNativeRevision = revision;
      // Compare against the revision that built the current engine, then against the
      // previous event, so the first event after a start is not ignored.
      const engineRevision = activeCredentialRevision;
      if (engineRevision !== null) {
        if (engineRevision !== revision) void resetClientEngine();
        return;
      }
      if (previous !== null && previous !== revision) void resetClientEngine();
    }
  );
}

/** True when the APK reports that the native vault can release credentials. */
export function isNativeCredentialMode(caps: PlatformCapabilities = androidNativeBridge.getCapabilities()): boolean {
  return caps.platform === 'android-native' && caps.nativeCredentialUse === 'one-shot-js-memory';
}

type ResolvedEngineCredentials = { cookies?: string; revision: number };

/** True when the credential source still reports the revision used to start the engine. */
function credentialsStillCurrent(revision: number): boolean {
  if (isNativeCredentialMode()) {
    return lastNativeRevision === null || lastNativeRevision === revision;
  }
  return getCookieVaultRevision() === revision;
}

/**
 * One credential source per runtime: the native vault inside the APK, the Web vault
 * in a browser. The released jar stays in this module and the engine options object.
 */
async function resolveEngineCookies(): Promise<ResolvedEngineCredentials> {
  if (!isNativeCredentialMode()) {
    return { cookies: await getCookieJarForEngine(), revision: getCookieVaultRevision() };
  }
  try {
    const release = await androidNativeBridge.releaseLocalCredentialForEngine();
    const jar = typeof release?.jar === 'string' ? release.jar : '';
    const revision = Number(release?.revision);
    return {
      cookies: jar.length > 0 ? jar : undefined,
      revision: Number.isFinite(revision) ? revision : 0,
    };
  } catch (err) {
    const code = err instanceof BridgeProtocolError ? err.code : undefined;
    // No import yet: extract cookie-less, exactly like the Web path.
    if (code === 'NOT_CONFIGURED' || code === 'UNSUPPORTED') {
      return { cookies: undefined, revision: 0 };
    }
    if (code === 'CREDENTIAL_LOCKED') {
      throw new CookieVaultError(
        'COOKIE_VAULT_LOCKED',
        'Unlock the native credential vault in Settings before extracting.'
      );
    }
    if (code === 'NEEDS_REIMPORT') {
      throw new CookieVaultError(
        'COOKIE_VAULT_NEEDS_REIMPORT',
        'Import cookies.txt again in Settings before extracting.'
      );
    }
    throw err;
  }
}

function proxyUrl(): string {
  const configured = normalizeApiBaseUrl(CORS_PROXY);
  if (CORS_PROXY && !configured) {
    throw new Error(
      'EXTRACTION_PROXY_INVALID: NEXT_PUBLIC_YTDLP_PROXY_URL must be an absolute HTTPS URL (or loopback HTTP for local development).'
    );
  }
  if (!configured && isClientOnlyNetworkMode()) {
    throw new Error(
      'EXTRACTION_PROXY_NOT_CONFIGURED: Client-only mode does not use the same-origin proxy route. Set NEXT_PUBLIC_YTDLP_PROXY_URL to a trusted proxy, or enable Server-assisted mode in Downloads → Network.'
    );
  }
  const resolved = new URL(configured ?? '/api/ytdlp-proxy', location.href).href;
  assertNetworkModeAllowsUrl(resolved);
  return resolved;
}

/** Proxy origin shown in Settings; never includes credentials. */
export function getExtractionProxyHost(): string {
  if (!CORS_PROXY && isClientOnlyNetworkMode()) return 'not-configured';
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

  // Never reuse a cached engine built with an older native credential revision.
  if (
    handlePromise &&
    isNativeCredentialMode() &&
    activeCredentialRevision !== null &&
    lastNativeRevision !== null &&
    activeCredentialRevision !== lastNativeRevision
  ) {
    void resetClientEngine();
  }

  if (!handlePromise) {
    engineInitState = 'loading';
    lastEngineError = null;
    notifyEngineStatus();

    const startGeneration = initGeneration;
    const pending = (async () => {
      // One retry covers a vault change racing with the ~43 MB engine start.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const attemptGeneration = initGeneration;
        const resolved = await resolveEngineCookies();
        const revision = resolved.revision;
        const instance = await engineFactory(engineOptions(resolved.cookies));

        if (attemptGeneration !== initGeneration) {
          await instance.close().catch(() => undefined);
          // A manual reset aborts; a vault mutation resets too, so rebuild with the new jar.
          if (credentialsStillCurrent(revision)) {
            throw new Error('CLIENT_ENGINE_RESET: The engine was reset while starting.');
          }
          continue;
        }

        if (credentialsStillCurrent(revision)) {
          activeHandle = instance;
          activeCredentialRevision = revision;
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
