/**
 * Decides where same-origin `/api/*` calls go at runtime.
 *
 * The Web/PWA target keeps its own Next.js Route Handlers, so it uses the current
 * origin. The bundled Android APK has no server: its shell is served from the
 * WebViewAssetLoader origin, so `/api/*` cannot exist there. In that case the app
 * uses an explicitly configured HTTPS API origin, or reports "unconfigured".
 */

/** The reserved AndroidX WebViewAssetLoader host for bundled assets. */
export const ANDROID_BUNDLED_SHELL_HOST = 'appassets.androidplatform.net';

/** Non-secret build-time API origin. Never put a credential here. */
export const API_BASE_URL_ENV = 'NEXT_PUBLIC_TM_API_BASE_URL';

export type ApiRuntimeKind = 'same-origin' | 'configured' | 'unconfigured';

export interface ApiRuntimeConfig {
  kind: ApiRuntimeKind;
  /** Absolute API origin without a trailing slash, or null for same-origin requests. */
  baseUrl: string | null;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Accepts an absolute http(s) URL. HTTPS is required except for a loopback
 * development server. Returns null for anything unusable.
 */
export function normalizeApiBaseUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.protocol !== 'https:' && !LOOPBACK_HOSTS.has(url.hostname)) return null;
  if (!url.hostname) return null;

  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

export function isBundledShellHost(hostname: string | null | undefined): boolean {
  return (hostname ?? '').trim().toLowerCase() === ANDROID_BUNDLED_SHELL_HOST;
}

export function resolveApiRuntime(input: {
  hostname?: string | null;
  configuredBaseUrl?: string | null;
}): ApiRuntimeConfig {
  const configured = normalizeApiBaseUrl(input.configuredBaseUrl ?? null);
  if (configured) return { kind: 'configured', baseUrl: configured };
  if (isBundledShellHost(input.hostname)) return { kind: 'unconfigured', baseUrl: null };
  return { kind: 'same-origin', baseUrl: null };
}

/** Reads the live browser location and the build-time configuration. */
export function getApiRuntime(): ApiRuntimeConfig {
  const hostname = typeof window === 'undefined' ? null : (window.location?.hostname ?? null);
  return resolveApiRuntime({
    hostname,
    configuredBaseUrl: process.env.NEXT_PUBLIC_TM_API_BASE_URL,
  });
}
