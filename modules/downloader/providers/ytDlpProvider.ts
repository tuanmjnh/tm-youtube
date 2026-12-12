import { resolveApiUrl } from '@/modules/platform/api/apiClient';
import type { MediaSourceDescriptor, ProviderCapabilities, SourceProvider } from '../domain/types';

/**
 * Resolves pages that are not direct media files (Vimeo, SoundCloud, 1000+ sites)
 * through the yt-dlp extractor: in the browser when JSPI is available, else server-side.
 */
// Direct media files are handled by DirectHttpProvider; everything else is a page to extract.
const DIRECT_MEDIA_PATH = /\.(mp3|m4a|aac|ogg|opus|wav|flac|weba|mp4|webm|mov|m4v|mkv|m3u8|xml|rss|atom)$/i;

export class YtDlpProvider implements SourceProvider {
  id = 'yt-dlp';
  displayName = 'yt-dlp Extractor';
  description = 'yt-dlp extraction in the browser, with a server fallback.';

  match(input: URL): boolean {
    return !DIRECT_MEDIA_PATH.test(input.pathname);
  }

  getCapabilities(): ProviderCapabilities {
    return {
      inspect: true,
      playAudio: false,
      playVideo: false,
      download: true,
      resume: false,
      playlist: false,
      requiresCors: false,
      requiresWorker: true,
      requiresServerHelper: false,
    };
  }

  async inspect(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
    // Dynamic: the browser engine must not reach the Node-only server extractor.
    const { isClientEngineSupported, extractMediaInBrowser } = await import('../extractors/ytDlpClient');
    if (isClientEngineSupported()) {
      try {
        return await extractMediaInBrowser(input.toString());
      } catch (error) {
        console.warn('yt-dlp in-browser extraction failed, falling back to the server:', error);
      }
    }
    return inspectOnServer(input, signal);
  }
}

async function inspectOnServer(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
  const endpoint = resolveApiUrl('/api/downloader/inspect');
  if (!endpoint) {
    return unavailableSource(
      input,
      'Extraction needs a configured API service, and this build has none. Use a direct media file URL instead.'
    );
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: input.toString() }),
    signal,
  });

  const payload = (await res.json().catch(() => null)) as
    | (MediaSourceDescriptor & { error?: string; code?: string })
    | null;

  if (!res.ok || !payload || payload.error) {
    return unavailableSource(
      input,
      payload?.error ??
        'The extractor could not read this URL. Paste a direct media file URL instead.'
    );
  }

  return payload;
}

function unavailableSource(input: URL, reason: string): MediaSourceDescriptor {
  return {
    id: `src_${Date.now()}`,
    providerId: 'yt-dlp',
    engine: 'server',
    canonicalUrl: input.toString(),
    title: 'Unsupported Source',
    mediaType: 'unknown',
    transport: 'unknown',
    formats: [],
    capabilities: {
      canPlay: false,
      canDownload: false,
      canResume: false,
      requiresMux: false,
      requiresProxy: false,
      requiresHelper: true,
    },
    policy: {
      status: 'restricted',
      code: 'EXTRACTOR_UNAVAILABLE',
      reasonMessage: reason,
    },
  };
}
