import { getApiRuntime, type ApiRuntimeConfig } from './runtimeConfig';

export type PlatformApiErrorCode =
  | 'NOT_CONFIGURED'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'NETWORK';

export class PlatformApiError extends Error {
  readonly code: PlatformApiErrorCode;
  readonly status?: number;

  constructor(code: PlatformApiErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'PlatformApiError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Builds the request URL for an API path.
 * Returns null when this runtime has no permitted API origin (bundled APK without
 * a configured `TM_API_BASE_URL`), so callers can show an explicit state instead
 * of sending a request that cannot succeed.
 */
export function resolveApiUrl(
  path: string,
  runtime: ApiRuntimeConfig = getApiRuntime()
): string | null {
  if (!path.startsWith('/')) {
    throw new PlatformApiError('INVALID_RESPONSE', 'API path must start with "/".');
  }
  if (runtime.kind === 'unconfigured') return null;
  return runtime.baseUrl ? `${runtime.baseUrl}${path}` : path;
}

export async function apiGetJson<T>(
  path: string,
  options: { signal?: AbortSignal; runtime?: ApiRuntimeConfig } = {}
): Promise<T> {
  const url = resolveApiUrl(path, options.runtime ?? getApiRuntime());
  if (!url) {
    throw new PlatformApiError(
      'NOT_CONFIGURED',
      'No YouTube API origin is configured for this build.'
    );
  }

  let response: Response;
  try {
    response = await fetch(url, {
      signal: options.signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    // Let React Query see real cancellations as cancellations.
    if (options.signal?.aborted) throw error;
    throw new PlatformApiError(
      'NETWORK',
      error instanceof Error ? error.message : 'API request failed.'
    );
  }

  if (!response.ok) {
    throw new PlatformApiError(
      'HTTP_ERROR',
      `API request failed with status ${response.status}.`,
      response.status
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new PlatformApiError('INVALID_RESPONSE', 'API returned invalid JSON.');
  }
}
