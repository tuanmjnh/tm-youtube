import { sanitizeFilename } from '@/lib/formatters';

export type DownloadUrlKind =
  | 'direct-media'
  | 'hls-manifest'
  | 'dash-manifest'
  | 'feed'
  | 'content-page'
  | 'unknown';

export const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'flac', 'weba']);
export const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv']);
export const HLS_EXTENSIONS = new Set(['m3u8']);
export const DASH_EXTENSIONS = new Set(['mpd']);
export const FEED_EXTENSIONS = new Set(['xml', 'rss', 'atom']);

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const KNOWN_CONTENT_PAGE_HOSTS = [
  'vimeo.com',
  'soundcloud.com',
  'dailymotion.com',
  'twitch.tv',
  'tiktok.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  'facebook.com',
  'reddit.com',
  'bilibili.com',
  'bandcamp.com',
];

const NON_MEDIA_EXTENSIONS = new Set([
  'html',
  'htm',
  'php',
  'asp',
  'aspx',
  'jsp',
  'json',
  'txt',
  'csv',
  'pdf',
  'zip',
  'tar',
  'gz',
  'rar',
  '7z',
  'exe',
  'dmg',
  'apk',
  'ipa',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'svg',
  'ico',
  'css',
  'js',
  'mjs',
  'wasm',
]);

function matchesHostSuffix(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}

export function extractPathExtension(url: URL): string {
  const pathParts = url.pathname.split('/').filter(Boolean);
  const lastSegment = pathParts[pathParts.length - 1] ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === lastSegment.length - 1) return '';
  return lastSegment.slice(dotIdx + 1).toLowerCase();
}

export function isAudioExtension(ext: string): boolean {
  return AUDIO_EXTENSIONS.has(ext.toLowerCase());
}

export function isVideoExtension(ext: string): boolean {
  return VIDEO_EXTENSIONS.has(ext.toLowerCase());
}

export function isDirectMediaExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return AUDIO_EXTENSIONS.has(lower) || VIDEO_EXTENSIONS.has(lower);
}

export function isYouTubeHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return YOUTUBE_HOSTS.has(host) || host.endsWith('.youtube.com');
}

/**
 * Classifies a URL for provider routing without making network requests.
 * Direct media detection is intentionally strict so HTML pages, manifests,
 * and unknown paths never get claimed as progressive media files.
 */
export function classifyDownloadUrl(rawUrl: string | URL): DownloadUrlKind {
  let url: URL;
  if (rawUrl instanceof URL) {
    url = rawUrl;
  } else {
    try {
      url = new URL(rawUrl.trim());
    } catch {
      return 'unknown';
    }
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'unknown';
  }

  const host = url.hostname.toLowerCase();
  if (isYouTubeHostname(host)) {
    return 'content-page';
  }

  const ext = extractPathExtension(url);
  if (HLS_EXTENSIONS.has(ext)) return 'hls-manifest';
  if (DASH_EXTENSIONS.has(ext)) return 'dash-manifest';
  if (FEED_EXTENSIONS.has(ext)) return 'feed';
  if (isDirectMediaExtension(ext)) return 'direct-media';

  if (ext === 'html' || ext === 'htm' || ext === 'php' || ext === 'asp' || ext === 'aspx') {
    return 'content-page';
  }

  if (KNOWN_CONTENT_PAGE_HOSTS.some((entry) => matchesHostSuffix(host, entry))) {
    return 'content-page';
  }

  if (ext && NON_MEDIA_EXTENSIONS.has(ext)) {
    return 'unknown';
  }

  // Extensionless paths with route segments are usually watch/content pages unless
  // an explicit media Content-Type is later discovered during probing.
  if (!ext && url.pathname.length > 1) {
    return 'content-page';
  }

  return 'unknown';
}

/**
 * Returns a display-safe URL with query string and hash secrets redacted.
 * For internal `/api/...` wrapper URLs, preserves the route path and only shows
 * the inner target host.
 */
export function redactUrlForDisplay(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed, 'https://placeholder.invalid');
    const isPlaceholder = parsed.origin === 'https://placeholder.invalid';
    const hasQuery = parsed.search.length > 1;
    const hasHash = parsed.hash.length > 1;

    if (isPlaceholder && parsed.pathname.startsWith('/api/')) {
      const inner = parsed.searchParams.get('url');
      if (inner) {
        const innerRedacted = redactUrlForDisplay(inner);
        return `${parsed.pathname} → ${innerRedacted}`;
      }
      return `${parsed.pathname}${hasQuery ? '?[redacted]' : ''}`;
    }

    const base = isPlaceholder ? parsed.pathname : `${parsed.origin}${parsed.pathname}`;
    const suffix = hasQuery ? '?[redacted]' : '';
    const hashSuffix = hasHash ? '#[redacted]' : '';
    return `${base}${suffix}${hashSuffix}`;
  } catch {
    return trimmed.split('?')[0].split('#')[0] || '';
  }
}

/**
 * Strips query parameters and fragments from any HTTP(S) URL embedded in an
 * error message so signed URLs or tokens cannot leak into UI diagnostics or logs.
 */
export function redactErrorMessage(message: string): string {
  return message.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => redactUrlForDisplay(match));
}

/**
 * Extracts a safe filename from a Content-Disposition header when CORS exposes it.
 * Supports RFC 5987 `filename*=` and quoted/unquoted `filename=`.
 */
export function sanitizeContentDispositionFilename(
  headerValue: string | null | undefined
): string | null {
  if (!headerValue) return null;

  let candidate: string | null = null;

  const starMatch = headerValue.match(/filename\*\s*=\s*"?(?:UTF-8''|utf-8'')([^;]+)/i);
  if (starMatch?.[1]) {
    const raw = starMatch[1].trim().replace(/"$/, '');
    try {
      candidate = decodeURIComponent(raw);
    } catch {
      candidate = raw;
    }
  }

  if (!candidate) {
    const plainMatch = headerValue.match(/filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/i);
    candidate = (plainMatch?.[1] ?? plainMatch?.[2] ?? '').trim() || null;
  }

  if (!candidate) return null;

  // Strip any directory separators or path traversal tokens before general sanitization.
  const baseName = candidate.replace(/^.*[\\/]/, '').replace(/\.\./g, '').trim();
  if (!baseName) return null;

  const cleaned = sanitizeFilename(baseName, '');
  return cleaned.length > 0 ? cleaned : null;
}

/** Extracts a sanitized filename from a URL pathname without query parameters or tokens. */
export function filenameFromUrlPathname(url: URL, fallback = 'media'): string {
  const segment = url.pathname.split('/').filter(Boolean).pop() ?? '';
  if (!segment) return fallback;
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }
  return sanitizeFilename(decoded, fallback);
}
