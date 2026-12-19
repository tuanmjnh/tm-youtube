import { getApiRuntime, normalizeApiBaseUrl } from '@/modules/platform/api/runtimeConfig';

/**
 * Download network mode. The deployed Web/PWA defaults to `client-only`: media bytes
 * never pass through a TM-Youtube server route. `server-assisted` must be turned on
 * explicitly and is never selected as a silent fallback.
 */
export type DownloadNetworkMode = 'client-only' | 'server-assisted';

/** Build-time policy can pin the mode; otherwise the user's stored choice applies. */
const BUILD_DEFAULT: DownloadNetworkMode =
  process.env.NEXT_PUBLIC_DOWNLOAD_NETWORK_MODE === 'server-assisted'
    ? 'server-assisted'
    : 'client-only';

const STORAGE_KEY = 'tm-youtube-download-network-mode';

const SERVER_MEDIA_PATHS = [
  '/api/downloader/inspect',
  '/api/downloader/fetch',
  '/api/ytdlp-proxy',
];

const listeners = new Set<() => void>();

let cachedMode: DownloadNetworkMode | null = null;

function readStoredMode(): DownloadNetworkMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'server-assisted' || stored === 'client-only' ? stored : null;
  } catch {
    return null;
  }
}

export function getDownloadNetworkMode(): DownloadNetworkMode {
  if (cachedMode) return cachedMode;
  cachedMode = readStoredMode() ?? BUILD_DEFAULT;
  return cachedMode;
}

export function setDownloadNetworkMode(mode: DownloadNetworkMode): void {
  cachedMode = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Private mode can block storage; the in-memory value still applies.
  }
  for (const listener of listeners) listener();
}

export function subscribeDownloadNetworkMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True when no server media route may be called, inspected, or proxied implicitly. */
export function isClientOnlyNetworkMode(): boolean {
  return getDownloadNetworkMode() === 'client-only';
}

/**
 * True when this build/runtime actually has a server API or validated external
 * proxy configured for server-assisted extraction/downloads.
 * Bundled APK shells without `NEXT_PUBLIC_TM_API_BASE_URL` return false.
 */
export function isServerAssistedConfigured(): boolean {
  const runtime = getApiRuntime();
  if (runtime.kind !== 'unconfigured') return true;
  return Boolean(normalizeApiBaseUrl(process.env.NEXT_PUBLIC_YTDLP_PROXY_URL));
}

/** Returns true if a URL targets one of this app's server-side media routes. */
export function isServerMediaRouteUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'https://placeholder.invalid';
    const parsed = new URL(trimmed, base);
    if (SERVER_MEDIA_PATHS.some((p) => parsed.pathname === p || parsed.pathname.startsWith(`${p}/`))) {
      return true;
    }
    const configuredBase = normalizeApiBaseUrl(process.env.NEXT_PUBLIC_TM_API_BASE_URL);
    if (configuredBase && parsed.origin === new URL(configuredBase).origin) {
      return SERVER_MEDIA_PATHS.some((p) => parsed.pathname.includes(p));
    }
    return false;
  } catch {
    return SERVER_MEDIA_PATHS.some((p) => trimmed.includes(p));
  }
}

/**
 * Centralized Client-only enforcement gate. Throws SERVER_ASSISTED_DISABLED if
 * any caller attempts to hit a server media route while in `client-only` mode.
 */
export function assertNetworkModeAllowsUrl(
  rawUrl: string,
  mode: DownloadNetworkMode = getDownloadNetworkMode()
): void {
  if (mode === 'client-only' && isServerMediaRouteUrl(rawUrl)) {
    const err = new Error(
      'SERVER_ASSISTED_DISABLED: Client-only mode blocks server media and proxy routes.'
    );
    err.name = 'NetworkModeError';
    throw err;
  }
}

/** Test helper: drops the cached value so the next read hits storage again. */
export function resetDownloadNetworkModeCache(): void {
  cachedMode = null;
}
