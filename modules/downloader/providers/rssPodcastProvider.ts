import { sanitizeFilename } from '@/lib/formatters';
import { resolveApiUrl } from '@/modules/platform/api/apiClient';
import type {
  MediaFormatDescriptor,
  MediaSourceDescriptor,
  ProviderCapabilities,
  SourceProvider,
} from '../domain/types';

export class RssPodcastProvider implements SourceProvider {
  id = 'rss-podcast';
  displayName = 'Podcast / RSS Enclosure';
  description = 'Publisher RSS/Atom feeds containing downloadable podcast enclosures.';

  match(input: URL): boolean {
    const lower = input.pathname.toLowerCase();
    const fmt = input.searchParams.get('format')?.toLowerCase();
    return (
      lower.endsWith('.xml') ||
      lower.endsWith('.rss') ||
      lower.endsWith('.atom') ||
      lower.includes('/feed') ||
      lower.includes('/podcast') ||
      fmt === 'rss' ||
      fmt === 'atom'
    );
  }

  getCapabilities(): ProviderCapabilities {
    return {
      inspect: true,
      playAudio: true,
      playVideo: false,
      download: true,
      resume: true,
      playlist: true,
      requiresCors: false,
      requiresWorker: false,
      requiresServerHelper: false,
    };
  }

  private unavailable(input: URL, reason: string): MediaSourceDescriptor {
    return {
      id: `rss_${Date.now()}`,
      providerId: this.id,
      canonicalUrl: input.toString(),
      title: input.hostname,
      mediaType: 'audio',
      transport: 'progressive',
      formats: [],
      capabilities: {
        canPlay: false,
        canDownload: false,
        canResume: false,
        requiresMux: false,
        requiresProxy: false,
        requiresHelper: false,
      },
      policy: {
        status: 'restricted',
        code: 'FORMAT_UNSUPPORTED',
        reasonMessage: reason,
      },
    };
  }

  async inspect(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
    const endpoint = resolveApiUrl(`/api/feeds/inspect?url=${encodeURIComponent(input.toString())}`);
    if (!endpoint) {
      return this.unavailable(
        input,
        'RSS feed parsing needs a configured API service, and this build has none. Paste a direct media file URL instead.'
      );
    }

    const res = await fetch(endpoint, {
      signal,
    });

    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      return this.unavailable(
        input,
        payload.error || 'Unable to parse RSS podcast feed from this URL.'
      );
    }

    const data = (await res.json()) as {
      title: string;
      author?: string;
      artworkUrl?: string;
      episodes: Array<{
        id: string;
        title: string;
        enclosureUrl: string;
        mimeType?: string;
        lengthBytes?: number;
        durationSeconds?: number;
      }>;
    };

    const formats: MediaFormatDescriptor[] = data.episodes.slice(0, 15).map((ep, idx) => ({
      id: ep.id || `ep_${idx}`,
      label: `${sanitizeFilename(ep.title, `Episode ${idx + 1}`)}`,
      container: ep.mimeType?.includes('mp4') ? 'm4a' : 'mp3',
      fileSizeBytes: ep.lengthBytes,
      isMuxed: true,
      directUrl: ep.enclosureUrl,
      requiresMux: false,
      mimeType: ep.mimeType || 'audio/mpeg',
    }));

    return {
      id: `rss_${Date.now()}`,
      providerId: this.id,
      canonicalUrl: input.toString(),
      title: data.title || 'Podcast Feed',
      creator: data.author || input.hostname,
      thumbnailUrl: data.artworkUrl,
      mediaType: 'audio',
      transport: 'progressive',
      formats,
      capabilities: {
        canPlay: formats.length > 0,
        canDownload: formats.length > 0,
        canResume: true,
        requiresMux: false,
        requiresProxy: false,
        requiresHelper: false,
      },
      policy:
        formats.length > 0
          ? { status: 'allowed', code: 'ALLOWED' }
          : {
              status: 'restricted',
              code: 'FORMAT_UNSUPPORTED',
              reasonMessage: 'No downloadable media enclosures found in this feed.',
            },
    };
  }
}
