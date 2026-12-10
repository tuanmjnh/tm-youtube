/**
 * Security & URL helpers for /api/media/stream.
 * Keeps direct audio streaming scoped strictly to same-app callers and verified YouTube CDN hosts.
 */

const ALLOWED_MEDIA_STREAM_SUFFIXES = ['.googlevideo.com'] as const;
const ALLOWED_MEDIA_STREAM_HOSTS = new Set(['googlevideo.com']);

export function isAllowedMediaStreamHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().trim().replace(/\.$/, '');
  if (!normalized) return false;
  if (ALLOWED_MEDIA_STREAM_HOSTS.has(normalized)) return true;
  return ALLOWED_MEDIA_STREAM_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

export interface MediaStreamRequestFacts {
  fetchSite: string | null;
  requestHost: string | null;
  referer: string | null;
  origin: string | null;
  providedKey: string | null;
  requiredKey?: string | null;
}

function parseHostname(rawHeader: string | null): string | null {
  if (!rawHeader) return null;
  try {
    return new URL(rawHeader).host.toLowerCase();
  } catch {
    return null;
  }
}

export function mediaStreamRequestDenial(
  facts: MediaStreamRequestFacts
): { status: number; message: string } | null {
  const { fetchSite, requestHost, referer, origin, providedKey, requiredKey } = facts;

  if (fetchSite === 'cross-site') {
    return { status: 403, message: 'Cross-site media streaming is not permitted.' };
  }

  const fetchSiteTrusted =
    fetchSite === 'same-origin' || fetchSite === 'same-site' || fetchSite === 'none';

  if (!fetchSiteTrusted) {
    // Some embedded media WebViews omit Sec-Fetch-Site on <audio> requests; accept only if Origin/Referer matches our host.
    const hostLower = requestHost?.toLowerCase() ?? null;
    const originHost = parseHostname(origin);
    const refererHost = parseHostname(referer);
    const sameHostHeader =
      Boolean(hostLower) && (originHost === hostLower || refererHost === hostLower);
    if (!sameHostHeader) {
      return { status: 403, message: 'Media stream requests must come from this app.' };
    }
  }

  if (requiredKey && providedKey !== requiredKey) {
    return { status: 401, message: 'Invalid media stream key.' };
  }

  return null;
}

export function buildDirectAudioStreamUrl(remoteUrl: string): string {
  const params = new URLSearchParams({ url: remoteUrl });
  const proxyKey = process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY;
  if (proxyKey) {
    params.set('key', proxyKey);
  }
  return `/api/media/stream?${params.toString()}`;
}
