const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export function isYouTubeHost(hostname: string): boolean {
  // Root-zone trailing dots resolve to the same host; strip before matching.
  const normalized = hostname.toLowerCase().trim().replace(/\.$/, '');
  if (YOUTUBE_HOSTS.has(normalized)) return true;
  return normalized.endsWith('.youtube.com') || normalized.endsWith('.youtube-nocookie.com');
}

export function isYouTubeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim(), 'http://localhost');
    // Server-engine jobs store the real target inside the fetch proxy's `url` param.
    if (parsed.pathname === '/api/downloader/fetch') {
      return isYouTubeUrl(parsed.searchParams.get('url') ?? '');
    }
    return isYouTubeHost(parsed.hostname);
  } catch {
    return false;
  }
}

export interface ParsedYouTubeTarget {
  type: 'video' | 'playlist' | 'channel' | 'search';
  videoId?: string;
  playlistId?: string;
  channelId?: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeTarget | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!isYouTubeHost(parsed.hostname)) return null;

    if (parsed.hostname.includes('youtu.be')) {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      if (id && VALID_ID_REGEX.test(id)) {
        return { type: 'video', videoId: id };
      }
    }

    const vParam = parsed.searchParams.get('v');
    if (vParam && VALID_ID_REGEX.test(vParam)) {
      return {
        type: 'video',
        videoId: vParam,
        playlistId: parsed.searchParams.get('list') ?? undefined,
      };
    }

    if (
      parsed.pathname.startsWith('/shorts/') ||
      parsed.pathname.startsWith('/embed/') ||
      parsed.pathname.startsWith('/live/')
    ) {
      const id = parsed.pathname.split('/').filter(Boolean)[1];
      if (id && VALID_ID_REGEX.test(id)) {
        return { type: 'video', videoId: id };
      }
    }

    const listParam = parsed.searchParams.get('list');
    if (listParam && VALID_ID_REGEX.test(listParam)) {
      return { type: 'playlist', playlistId: listParam };
    }

    if (parsed.pathname.startsWith('/channel/')) {
      const channelId = parsed.pathname.split('/').filter(Boolean)[1];
      if (channelId && VALID_ID_REGEX.test(channelId)) {
        return { type: 'channel', channelId };
      }
    }

    return null;
  } catch {
    return null;
  }
}

export const YouTubePolicyGuard = {
  isYouTubeUrl,
  isYouTubeHost,
  parseYouTubeUrl,
};
