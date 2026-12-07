import { sanitizeFilename } from '@/lib/formatters';
import type {
  MediaFormatDescriptor,
  MediaSourceDescriptor,
  ProviderCapabilities,
  SourceProvider,
} from '../domain/types';

function resolveRelativeUrl(base: URL, target: string): string {
  return new URL(target.trim(), base).toString();
}

export function checkHlsManifestEncryption(manifestText: string): boolean {
  const keyLines = manifestText
    .split(/\r?\n/)
    .filter((line) => line.startsWith('#EXT-X-KEY:'));
  return keyLines.some((line) => !line.includes('METHOD=NONE'));
}

export async function resolveHlsSegments(
  playlistUrl: string,
  signal?: AbortSignal
): Promise<string[]> {
  const parsed = new URL(playlistUrl);
  const res = await fetch(parsed.toString(), { mode: 'cors', signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while fetching HLS variant playlist`);
  }
  const text = await res.text();
  if (checkHlsManifestEncryption(text)) {
    throw new Error('DRM_OR_PROTECTED_MEDIA: Encrypted HLS variants cannot be downloaded.');
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  return lines
    .filter((l) => l.length > 0 && !l.startsWith('#'))
    .map((l) => resolveRelativeUrl(parsed, l));
}

export class HlsProvider implements SourceProvider {
  id = 'hls';
  displayName = 'Public Non-DRM HLS (VOD)';
  description = 'Public non-DRM HLS playlists (.m3u8) with segment-level download.';

  match(input: URL): boolean {
    return input.pathname.toLowerCase().endsWith('.m3u8');
  }

  getCapabilities(): ProviderCapabilities {
    return {
      inspect: true,
      playAudio: true,
      playVideo: true,
      download: true,
      resume: true,
      playlist: false,
      requiresCors: true,
      requiresWorker: false,
      requiresServerHelper: false,
      maxRecommendedBrowserFileBytes: 1024 * 1024 * 1024,
    };
  }

  async inspect(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
    let manifestText = '';
    try {
      const res = await fetch(input.toString(), { mode: 'cors', signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      manifestText = await res.text();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      return {
        id: `hls_${Date.now()}`,
        providerId: this.id,
        canonicalUrl: input.toString(),
        title: sanitizeFilename(input.pathname.split('/').pop() || 'HLS Stream'),
        mediaType: 'audio-video',
        transport: 'hls',
        formats: [],
        capabilities: {
          canPlay: true,
          canDownload: false,
          canResume: false,
          requiresMux: false,
          requiresProxy: true,
          requiresHelper: false,
        },
        policy: {
          status: 'restricted',
          code: 'CORS_BLOCKED',
          reasonMessage:
            'Could not fetch the HLS playlist due to CORS or network restrictions.',
        },
      };
    }

    // Enforce strict non-DRM check
    if (checkHlsManifestEncryption(manifestText)) {
      return {
        id: `hls_${Date.now()}`,
        providerId: this.id,
        canonicalUrl: input.toString(),
        title: sanitizeFilename(input.pathname.split('/').pop() || 'Protected HLS'),
        mediaType: 'audio-video',
        transport: 'hls',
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
          status: 'blocked',
          code: 'DRM_OR_PROTECTED_MEDIA',
          reasonMessage:
            'Encrypted or DRM-protected HLS streams are blocked and cannot be downloaded.',
        },
      };
    }

    const lines = manifestText.split(/\r?\n/).map((l) => l.trim());
    const formats: MediaFormatDescriptor[] = [];

    if (manifestText.includes('#EXT-X-STREAM-INF:')) {
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF:')) {
          const info = lines[i];
          const nextUri = lines[i + 1];
          if (!nextUri || nextUri.startsWith('#')) continue;

          const bwMatch = info.match(/BANDWIDTH=(\d+)/);
          const resMatch = info.match(/RESOLUTION=(\d+)x(\d+)/);
          const bitrate = bwMatch ? Number(bwMatch[1]) : undefined;
          const width = resMatch ? Number(resMatch[1]) : undefined;
          const height = resMatch ? Number(resMatch[2]) : undefined;

          formats.push({
            id: `hls_variant_${formats.length}`,
            label: height ? `${height}p HLS (${Math.round((bitrate ?? 0) / 1000)} kbps)` : `Variant ${formats.length + 1}`,
            container: 'ts',
            width,
            height,
            bitrate,
            isMuxed: true,
            directUrl: resolveRelativeUrl(input, nextUri),
            requiresMux: false,
            mimeType: 'video/mp2t',
          });
        }
      }
    } else {
      const segments = lines
        .filter((l) => l.length > 0 && !l.startsWith('#'))
        .map((l) => resolveRelativeUrl(input, l));

      if (segments.length > 0) {
        formats.push({
          id: 'hls_vod_segments',
          label: `HLS VOD (${segments.length} segments)`,
          container: 'ts',
          isMuxed: true,
          directUrl: input.toString(),
          requiresMux: false,
          mimeType: 'video/mp2t',
          segmentUrls: segments,
        });
      }
    }

    const title = sanitizeFilename(
      (input.pathname.split('/').pop() || 'HLS Stream').replace(/\.m3u8$/i, ''),
      'HLS Stream'
    );

    return {
      id: `hls_${Date.now()}`,
      providerId: this.id,
      canonicalUrl: input.toString(),
      title,
      creator: input.hostname,
      mediaType: 'audio-video',
      transport: 'hls',
      formats,
      capabilities: {
        canPlay: true,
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
              reasonMessage: 'No downloadable VOD segments found in this HLS playlist.',
            },
    };
  }
}
