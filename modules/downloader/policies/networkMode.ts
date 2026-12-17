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

/** Test helper: drops the cached value so the next read hits storage again. */
export function resetDownloadNetworkModeCache(): void {
  cachedMode = null;
}
