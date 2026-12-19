import type { MediaSourceDescriptor } from '../domain/types';
import { redactErrorMessage } from '../domain/urlClassifier';
import {
  assertNetworkModeAllowsUrl,
  getDownloadNetworkMode,
  isClientOnlyNetworkMode,
  isServerAssistedConfigured,
  subscribeDownloadNetworkMode,
  type DownloadNetworkMode,
} from '../policies/networkMode';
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

export interface ClientEngineProgress {
  bytesDownloaded: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  merging: boolean;
}

export type ClientEngineStatus = 'unsupported' | 'idle' | 'loading' | 'ready' | 'failed';

export type YtDlpRuntimeErrorCode =
  | 'CLIENT_ENGINE_UNSUPPORTED'
  | 'ENGINE_INITIALIZATION_FAILED'
  | 'ENGINE_ASSET_LOAD_FAILED'
  | 'WORKER_INITIALIZATION_FAILED'
  | 'WASM_INITIALIZATION_FAILED'
  | 'PYODIDE_INITIALIZATION_FAILED'
  | 'FFMPEG_INITIALIZATION_FAILED'
  | 'EXTRACTION_PROXY_NOT_CONFIGURED'
  | 'EXTRACTION_PROXY_INVALID'
  | 'EXTRACTION_PROXY_UNAVAILABLE'
  | 'SOURCE_CORS_RESTRICTED'
  | 'SOURCE_NETWORK_ERROR'
  | 'SOURCE_AUTH_REQUIRED'
  | 'SOURCE_ACCESS_DENIED'
  | 'SOURCE_UNSUPPORTED'
  | 'YOUTUBE_AUTH_REQUIRED'
  | 'YOUTUBE_BOT_CHALLENGE'
  | 'SERVER_ASSISTED_DISABLED'
  | 'CLIENT_ENGINE_RESET'
  | 'COOKIE_VAULT_LOCKED'
  | 'COOKIE_VAULT_NEEDS_REIMPORT'
  | 'COOKIE_VAULT_CHANGED'
  | 'UNKNOWN';

export interface BrowserSupportInfo {
  worker: boolean;
  webAssembly: boolean;
  suspending: boolean;
  promising: boolean;
  jspiSupported: boolean;
}

export interface YtDlpProxyDiagnostics {
  /** Verified against @project516/yt-dlp-wasm@0.8.0: corsProxy is optional to initialize. */
  requiredForEngineInit: false;
  /** Sites that block cross-origin browser reads still require a user-operated CORS proxy. */
  requiredForCorsBlockedSites: true;
  configured: boolean;
  valid: boolean;
  status: 'configured' | 'server-route' | 'not-configured' | 'invalid';
  host: string | null;
  /** Boolean presence only; never exposes the key value. */
  hasKey: boolean;
}

export interface YtDlpRuntimeDiagnostics {
  browserSupport: BrowserSupportInfo;
  engine: {
    status: ClientEngineStatus;
    errorCode: YtDlpRuntimeErrorCode | null;
    errorMessage: string | null;
    lastExtractorOutcome: ExtractorOutcome;
    lastExtractorErrorCode: YtDlpRuntimeErrorCode | null;
  };
  networkMode: {
    mode: DownloadNetworkMode;
    serverAssistedConfigured: boolean;
  };
  proxy: YtDlpProxyDiagnostics;
  assets: {
    engineUrl: string;
    pyodideOverrideConfigured: boolean;
    ffmpegOverrideConfigured: boolean;
    wheelOverrideConfigured: boolean;
    /** Verified against @project516/yt-dlp-wasm@0.8.0: download() returns full Uint8Array buffers. */
    streamingToOpfsSupported: false;
  };
}

let handlePromise: Promise<BrowserYtDlp> | null = null;
let activeHandle: BrowserYtDlp | null = null;
let engineInitState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
let lastEngineError: string | null = null;
let lastEngineErrorCode: YtDlpRuntimeErrorCode | null = null;
let initGeneration = 0;
let runtimeBindingsAttached = false;
// Native vault revision used to build the current engine handle (null = no native vault).
let activeCredentialRevision: number | null = null;
let activeConfigSignature: string | null = null;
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
  | 'access-denied'
  | 'cors-restricted'
  | 'network-error'
  | 'unsupported'
  | 'unknown';

let lastExtractorOutcome: ExtractorOutcome = 'unknown';
let lastExtractorErrorCode: YtDlpRuntimeErrorCode | null = null;

/** Last non-secret extractor result category for Settings; never contains cookie data. */
export function getLastExtractorOutcome(): ExtractorOutcome {
  return lastExtractorOutcome;
}

export function getLastExtractorErrorCode(): YtDlpRuntimeErrorCode | null {
  return lastExtractorErrorCode;
}

const KNOWN_ERROR_PREFIXES: readonly YtDlpRuntimeErrorCode[] = [
  'CLIENT_ENGINE_UNSUPPORTED',
  'ENGINE_INITIALIZATION_FAILED',
  'ENGINE_ASSET_LOAD_FAILED',
  'WORKER_INITIALIZATION_FAILED',
  'WASM_INITIALIZATION_FAILED',
  'PYODIDE_INITIALIZATION_FAILED',
  'FFMPEG_INITIALIZATION_FAILED',
  'EXTRACTION_PROXY_NOT_CONFIGURED',
  'EXTRACTION_PROXY_INVALID',
  'EXTRACTION_PROXY_UNAVAILABLE',
  'SOURCE_CORS_RESTRICTED',
  'SOURCE_NETWORK_ERROR',
  'SOURCE_AUTH_REQUIRED',
  'SOURCE_ACCESS_DENIED',
  'SOURCE_UNSUPPORTED',
  'YOUTUBE_AUTH_REQUIRED',
  'YOUTUBE_BOT_CHALLENGE',
  'SERVER_ASSISTED_DISABLED',
  'CLIENT_ENGINE_RESET',
  'COOKIE_VAULT_LOCKED',
  'COOKIE_VAULT_NEEDS_REIMPORT',
  'COOKIE_VAULT_CHANGED',
];

function extractPrefixedCode(message: string): YtDlpRuntimeErrorCode | null {
  for (const code of KNOWN_ERROR_PREFIXES) {
    if (message === code || message.startsWith(`${code}:`)) {
      return code;
    }
  }
  return null;
}

export function classifyInitError(err: unknown): YtDlpRuntimeErrorCode {
  const message = err instanceof Error ? err.message : String(err);
  const prefixed = extractPrefixedCode(message);
  if (prefixed) return prefixed;

  if (/ffmpeg/i.test(message)) return 'FFMPEG_INITIALIZATION_FAILED';
  if (/pyodide|micropip/i.test(message)) return 'PYODIDE_INITIALIZATION_FAILED';
  if (
    /wheel|runtime-manifest|vendor\/yt-dlp-wasm|dynamically imported module|chunkloaderror|\b404\b|not found|asset|load failed|networkerror|failed to fetch|fetch/i.test(
      message
    )
  ) {
    return 'ENGINE_ASSET_LOAD_FAILED';
  }
  if (/failed to construct 'worker'|worker|importscripts/i.test(message)) {
    return 'WORKER_INITIALIZATION_FAILED';
  }
  if (/webassembly|wasm|suspending|promising|compileerror|linkerror|runtimeerror/i.test(message)) {
    return 'WASM_INITIALIZATION_FAILED';
  }
  return 'ENGINE_INITIALIZATION_FAILED';
}

function classifyExtractorError(err: unknown): {
  outcome: ExtractorOutcome;
  code: YtDlpRuntimeErrorCode;
} {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('CLIENT_ENGINE_UNSUPPORTED')) {
    return { outcome: 'unsupported', code: 'CLIENT_ENGINE_UNSUPPORTED' };
  }
  // Bot challenges also mention "sign in"; check the challenge phrase first.
  if (/not a bot|captcha|unusual traffic/i.test(message)) {
    return { outcome: 'bot-challenge', code: 'YOUTUBE_BOT_CHALLENGE' };
  }
  if (/sign in to confirm|log ?in|login required|authentication|cookies/i.test(message)) {
    return { outcome: 'auth-required', code: 'YOUTUBE_AUTH_REQUIRED' };
  }
  if (/\b(401|403)\b|forbidden|unauthorized|access denied|private video/i.test(message)) {
    return { outcome: 'access-denied', code: 'SOURCE_ACCESS_DENIED' };
  }
  if (/cors|cross-origin|access-control-allow-origin/i.test(message)) {
    return { outcome: 'cors-restricted', code: 'SOURCE_CORS_RESTRICTED' };
  }
  if (/unsupported url|no suitable extractor|is not a valid url|not supported/i.test(message)) {
    return { outcome: 'unsupported', code: 'SOURCE_UNSUPPORTED' };
  }
  if (/proxy/i.test(message)) {
    return { outcome: 'network-error', code: 'EXTRACTION_PROXY_UNAVAILABLE' };
  }
  if (/ENOTFOUND|ECONN|network|failed to fetch|fetch failed|timed? ?out/i.test(message)) {
    const proxy = resolveProxyConfig();
    if (!proxy.url && isClientOnlyNetworkMode()) {
      return { outcome: 'cors-restricted', code: 'SOURCE_CORS_RESTRICTED' };
    }
    return { outcome: 'network-error', code: 'SOURCE_NETWORK_ERROR' };
  }
  return { outcome: 'unknown', code: 'UNKNOWN' };
}

function annotateError(err: unknown, code: YtDlpRuntimeErrorCode): Error {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMessage = redactErrorMessage(rawMessage);
  if (code === 'UNKNOWN') {
    const generic = new Error(safeMessage);
    generic.name = err instanceof Error ? err.name : 'Error';
    return generic;
  }
  if (safeMessage.startsWith(`${code}:`)) {
    const existing = new Error(safeMessage);
    existing.name = err instanceof Error ? err.name : 'Error';
    return existing;
  }
  const annotated = new Error(`${code}: ${safeMessage}`);
  annotated.name = err instanceof Error ? err.name : 'Error';
  return annotated;
}

/** Detailed browser JSPI capability inspection (never reflects engine init failures). */
export function getBrowserSupportInfo(): BrowserSupportInfo {
  const worker = typeof Worker !== 'undefined';
  const webAssembly = typeof WebAssembly !== 'undefined';
  const suspending =
    webAssembly && typeof (WebAssembly as { Suspending?: unknown }).Suspending === 'function';
  const promising =
    webAssembly && typeof (WebAssembly as { promising?: unknown }).promising === 'function';
  return {
    worker,
    webAssembly,
    suspending,
    promising,
    jspiSupported: worker && webAssembly && suspending && promising,
  };
}

/** Browser supports Dedicated Worker + WebAssembly JSPI required by Pyodide. */
export function hasJspiSupport(): boolean {
  return getBrowserSupportInfo().jspiSupported;
}

/**
 * Browser capability check ONLY. Initialization failures are reported separately via
 * `getClientEngineStatus()` and `getClientEngineErrorCode()`.
 */
export function isClientEngineSupported(): boolean {
  return hasJspiSupport();
}

/** Read-only view for Settings; never triggers the ~43 MB engine download. */
export function getClientEngineStatus(): ClientEngineStatus {
  if (!hasJspiSupport()) return 'unsupported';
  return engineInitState;
}

export function getClientEngineError(): string | null {
  return lastEngineError;
}

export function getClientEngineErrorCode(): YtDlpRuntimeErrorCode | null {
  return lastEngineErrorCode;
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
  activeConfigSignature = null;
  engineInitState = 'idle';
  lastEngineError = null;
  lastEngineErrorCode = null;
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
 * Vault mutations and network/proxy mode changes invalidate the cached engine.
 * Inside the APK the native vault is the only credential source, so its revision is watched too.
 */
function bindRuntimeListeners(): void {
  if (runtimeBindingsAttached) return;
  runtimeBindingsAttached = true;
  subscribeCookieVault(() => {
    void resetClientEngine();
  });
  subscribeDownloadNetworkMode(() => {
    if (activeHandle || handlePromise || engineInitState === 'failed') {
      void resetClientEngine();
    }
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
export function isNativeCredentialMode(
  caps: PlatformCapabilities = androidNativeBridge.getCapabilities()
): boolean {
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

type ResolvedProxyConfig = {
  status: 'configured' | 'server-route' | 'not-configured' | 'invalid';
  url: string | null;
  host: string | null;
  hasKey: boolean;
  errorCode: YtDlpRuntimeErrorCode | null;
};

function readRawProxyUrl(): string {
  return process.env.NEXT_PUBLIC_YTDLP_PROXY_URL?.trim() || '';
}

function readRawProxyKey(): string {
  return process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY?.trim() || '';
}

/**
 * Resolves the optional `corsProxy` configuration for `@project516/yt-dlp-wasm@0.8.0`.
 * Verified from package source: `corsProxy` is optional to initialize the worker/WASM
 * engine, so Client-only mode without a proxy initializes cleanly and never falls back
 * to `/api/ytdlp-proxy`.
 */
function resolveProxyConfig(): ResolvedProxyConfig {
  const raw = readRawProxyUrl();
  const hasKey = readRawProxyKey().length > 0;

  if (raw) {
    const normalized = normalizeApiBaseUrl(raw);
    if (!normalized) {
      return {
        status: 'invalid',
        url: null,
        host: null,
        hasKey,
        errorCode: 'EXTRACTION_PROXY_INVALID',
      };
    }
    const parsed = new URL(normalized);
    return {
      status: 'configured',
      url: normalized,
      host: parsed.host,
      hasKey,
      errorCode: null,
    };
  }

  if (isClientOnlyNetworkMode()) {
    return {
      status: 'not-configured',
      url: null,
      host: null,
      hasKey: false,
      errorCode: null,
    };
  }

  if (!isServerAssistedConfigured()) {
    return {
      status: 'not-configured',
      url: null,
      host: null,
      hasKey: false,
      errorCode: null,
    };
  }

  const base = typeof location === 'undefined' ? 'https://localhost' : location.href;
  const resolved = new URL('/api/ytdlp-proxy', base).href;
  return {
    status: 'server-route',
    url: resolved,
    host: new URL(resolved).host,
    hasKey: false,
    errorCode: null,
  };
}

function computeConfigSignature(proxy: ResolvedProxyConfig): string {
  return `${getDownloadNetworkMode()}|${proxy.status}|${proxy.url ?? 'none'}|${proxy.hasKey}`;
}

/** Proxy origin shown in Settings; never includes credentials or proxy keys. */
export function getExtractionProxyHost(): string {
  const proxy = resolveProxyConfig();
  if (proxy.status === 'invalid') return 'invalid-config';
  if (proxy.status === 'not-configured' || !proxy.host) return 'not-configured';
  return proxy.host;
}

/** Sanitized runtime diagnostics snapshot for Settings and bug reports. */
export function getYtDlpRuntimeDiagnostics(): YtDlpRuntimeDiagnostics {
  const proxy = resolveProxyConfig();
  const status = getClientEngineStatus();
  return {
    browserSupport: getBrowserSupportInfo(),
    engine: {
      status,
      errorCode: status === 'unsupported' ? 'CLIENT_ENGINE_UNSUPPORTED' : lastEngineErrorCode,
      errorMessage: lastEngineError,
      lastExtractorOutcome,
      lastExtractorErrorCode,
    },
    networkMode: {
      mode: getDownloadNetworkMode(),
      serverAssistedConfigured: isServerAssistedConfigured(),
    },
    proxy: {
      requiredForEngineInit: false,
      requiredForCorsBlockedSites: true,
      configured: proxy.status === 'configured' || proxy.status === 'server-route',
      valid: proxy.status !== 'invalid',
      status: proxy.status,
      host: proxy.host,
      hasKey: proxy.hasKey,
    },
    assets: {
      engineUrl: ENGINE_URL,
      pyodideOverrideConfigured: Boolean(process.env.NEXT_PUBLIC_YTDLP_PYODIDE_URL?.trim()),
      ffmpegOverrideConfigured: Boolean(process.env.NEXT_PUBLIC_YTDLP_FFMPEG_CORE_URL?.trim()),
      wheelOverrideConfigured: Boolean(process.env.NEXT_PUBLIC_YTDLP_WHEEL_URL?.trim()),
      streamingToOpfsSupported: false,
    },
  };
}

function engineOptions(cookies: string | undefined, proxy: ResolvedProxyConfig): EngineOptions {
  if (proxy.status === 'invalid') {
    throw new Error(
      'EXTRACTION_PROXY_INVALID: NEXT_PUBLIC_YTDLP_PROXY_URL must be an absolute HTTPS URL (or loopback HTTP for local development).'
    );
  }
  if (proxy.url) {
    assertNetworkModeAllowsUrl(proxy.url);
  }

  const rawProxyKey = readRawProxyKey();
  const pyodideIndexURL = process.env.NEXT_PUBLIC_YTDLP_PYODIDE_URL?.trim() || undefined;
  const ffmpegCoreURL = process.env.NEXT_PUBLIC_YTDLP_FFMPEG_CORE_URL?.trim() || undefined;
  const wheelURL = process.env.NEXT_PUBLIC_YTDLP_WHEEL_URL?.trim() || undefined;

  return {
    ...(proxy.url ? { corsProxy: proxy.url } : {}),
    ...(proxy.url && rawProxyKey ? { corsProxyKey: rawProxyKey } : {}),
    ...(pyodideIndexURL ? { pyodideIndexURL } : {}),
    ...(ffmpegCoreURL ? { ffmpegCoreURL } : {}),
    ...(wheelURL ? { wheelURL } : {}),
    ...(cookies ? { cookies } : {}),
  };
}

function getHandle(): Promise<BrowserYtDlp> {
  if (!hasJspiSupport()) {
    return Promise.reject(
      new Error('CLIENT_ENGINE_UNSUPPORTED: Browser lacks WebAssembly JSPI support.')
    );
  }
  bindRuntimeListeners();

  const currentProxy = resolveProxyConfig();
  const currentSignature = computeConfigSignature(currentProxy);

  // Never reuse a cached engine built with an older native credential revision or proxy config.
  if (
    handlePromise &&
    ((isNativeCredentialMode() &&
      activeCredentialRevision !== null &&
      lastNativeRevision !== null &&
      activeCredentialRevision !== lastNativeRevision) ||
      (activeConfigSignature !== null && activeConfigSignature !== currentSignature))
  ) {
    void resetClientEngine();
  }

  if (!handlePromise) {
    engineInitState = 'loading';
    lastEngineError = null;
    lastEngineErrorCode = null;
    activeConfigSignature = currentSignature;
    notifyEngineStatus();

    const startGeneration = initGeneration;
    const pending = (async () => {
      // One retry covers a vault change racing with the ~43 MB engine start.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const attemptGeneration = initGeneration;
        const resolved = await resolveEngineCookies();
        const revision = resolved.revision;
        const proxy = resolveProxyConfig();
        const options = engineOptions(resolved.cookies, proxy);
        const signature = computeConfigSignature(proxy);
        const instance = await engineFactory(options);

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
          activeConfigSignature = signature;
          engineInitState = 'ready';
          lastEngineError = null;
          lastEngineErrorCode = null;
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
      const code = classifyInitError(err);
      const safeMessage = redactErrorMessage(err instanceof Error ? err.message : String(err));
      engineInitState = 'failed';
      lastEngineErrorCode = code;
      lastEngineError = safeMessage;
      activeHandle = null;
      if (handlePromise === pending) handlePromise = null;
      notifyEngineStatus();
    });
  }
  return handlePromise;
}

/**
 * Explicitly initializes or retries the in-browser engine without issuing a media extraction.
 * Safe to invoke from Settings UI buttons.
 */
export async function initializeClientEngine(): Promise<{
  status: ClientEngineStatus;
  errorCode: YtDlpRuntimeErrorCode | null;
  error: string | null;
}> {
  if (!hasJspiSupport()) {
    return {
      status: 'unsupported',
      errorCode: 'CLIENT_ENGINE_UNSUPPORTED',
      error: 'Browser lacks WebAssembly JSPI support.',
    };
  }
  if (engineInitState === 'failed') {
    await resetClientEngine();
  }
  try {
    await getHandle();
    return {
      status: getClientEngineStatus(),
      errorCode: lastEngineErrorCode,
      error: lastEngineError,
    };
  } catch (err) {
    return {
      status: getClientEngineStatus(),
      errorCode: lastEngineErrorCode ?? classifyInitError(err),
      error: lastEngineError ?? redactErrorMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

export async function extractMediaInBrowser(rawUrl: string): Promise<MediaSourceDescriptor> {
  let ytdlp: BrowserYtDlp;
  try {
    ytdlp = await getHandle();
  } catch (err) {
    const code = classifyInitError(err);
    throw annotateError(err, code);
  }

  try {
    const info = await ytdlp.extractInfo(rawUrl, YTDLP_EXTRACT_OPTIONS);
    lastExtractorOutcome = 'success';
    lastExtractorErrorCode = null;
    return buildYtDlpDescriptor(info, rawUrl, 'client');
  } catch (err) {
    // Source/extraction errors must NEVER poison `engineInitState` to 'failed'.
    if (err instanceof CookieVaultError) {
      lastExtractorOutcome = 'auth-required';
      lastExtractorErrorCode =
        err.code === 'COOKIE_VAULT_NEEDS_REIMPORT'
          ? 'COOKIE_VAULT_NEEDS_REIMPORT'
          : 'COOKIE_VAULT_LOCKED';
      throw err;
    }
    const { outcome, code } = classifyExtractorError(err);
    lastExtractorOutcome = outcome;
    lastExtractorErrorCode = code;
    throw annotateError(err, code);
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
  let ytdlp: BrowserYtDlp;
  try {
    ytdlp = await getHandle();
  } catch (err) {
    throw annotateError(err, classifyInitError(err));
  }

  let merging = false;
  try {
    return await ytdlp.download(rawUrl, ytDlpDownloadOptions(formatId), {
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
  } catch (err) {
    const { outcome, code } = classifyExtractorError(err);
    lastExtractorOutcome = outcome;
    lastExtractorErrorCode = code;
    throw annotateError(err, code);
  }
}
