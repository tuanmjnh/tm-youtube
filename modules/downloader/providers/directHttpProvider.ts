import { sanitizeFilename } from '@/lib/formatters';
import type { MediaSourceDescriptor, ProviderCapabilities, SourceProvider } from '../domain/types';

const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'flac', 'weba']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv']);

function inferExtension(url: URL, contentType?: string | null): string {
  const pathParts = url.pathname.split('/').filter(Boolean);
  const lastSegment = pathParts[pathParts.length - 1] ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < lastSegment.length - 1) {
    return lastSegment.slice(dotIdx + 1).toLowerCase();
  }
  if (contentType) {
    if (contentType.includes('mpeg')) return 'mp3';
    if (contentType.includes('mp4')) return 'mp4';
    if (contentType.includes('webm')) return 'webm';
    if (contentType.includes('ogg')) return 'ogg';
    if (contentType.includes('wav')) return 'wav';
    if (contentType.includes('flac')) return 'flac';
    if (contentType.includes('aac')) return 'aac';
  }
  return '';
}

function inferMediaType(ext: string, contentType?: string | null): 'audio' | 'video' | 'audio-video' | 'unknown' {
  if (contentType?.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext)) return 'audio';
  if (contentType?.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) return 'audio-video';
  return 'unknown';
}

export class DirectHttpProvider implements SourceProvider {
  id = 'direct-http';
  displayName = 'Direct HTTP(S) Media';
  description = 'Direct progressive audio/video file URLs with browser CORS support.';

  match(input: URL): boolean {
    const ext = inferExtension(input);
    return AUDIO_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext) || !input.pathname.endsWith('.m3u8');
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
      maxRecommendedBrowserFileBytes: 2 * 1024 * 1024 * 1024,
    };
  }

  async inspect(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
    let contentType: string | null = null;
    let contentLength: number | undefined;
    let acceptsRanges = false;
    let corsBlocked = false;
    let httpErrorStatus: number | null = null;

    try {
      const headRes = await fetch(input.toString(), {
        method: 'HEAD',
        mode: 'cors',
        signal,
      });

      if (headRes.ok || headRes.status === 206) {
        contentType = headRes.headers.get('content-type');
        const lenStr = headRes.headers.get('content-length');
        if (lenStr && /^\d+$/.test(lenStr)) {
          contentLength = Number(lenStr);
        }
        acceptsRanges = headRes.headers.get('accept-ranges') === 'bytes';
      } else if (headRes.status === 405 || headRes.status === 501) {
        const rangeRes = await fetch(input.toString(), {
          method: 'GET',
          headers: { Range: 'bytes=0-1' },
          mode: 'cors',
          signal,
        });
        await rangeRes.body?.cancel().catch(() => undefined);
        if (rangeRes.ok || rangeRes.status === 206) {
          contentType = rangeRes.headers.get('content-type');
          const contentRange = rangeRes.headers.get('content-range');
          if (contentRange) {
            const match = contentRange.match(/\/(\d+)$/);
            if (match) contentLength = Number(match[1]);
            acceptsRanges = true;
          } else {
            const lenStr = rangeRes.headers.get('content-length');
            if (lenStr && /^\d+$/.test(lenStr)) contentLength = Number(lenStr);
          }
        } else {
          httpErrorStatus = rangeRes.status;
        }
      } else {
        httpErrorStatus = headRes.status;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      corsBlocked = true;
    }

    // A watch page is not a media file; let the yt-dlp extractor handle it.
    if (contentType?.toLowerCase().includes('text/html')) {
      return {
        id: `src_${Date.now()}`,
        providerId: this.id,
        canonicalUrl: input.toString(),
        title: input.hostname,
        mediaType: 'unknown',
        transport: 'unknown',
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
          reasonMessage: 'This URL is an HTML page, not a media file.',
        },
      };
    }

    const ext = inferExtension(input, contentType);
    const rawName = decodeURIComponent(
      input.pathname.split('/').filter(Boolean).pop() || `media-${Date.now()}${ext ? `.${ext}` : ''}`
    );
    const title = sanitizeFilename(rawName.replace(/\.[^.]+$/, ''), 'Direct Media');
    const mediaType = inferMediaType(ext, contentType);
    const isMediaLike =
      mediaType !== 'unknown' ||
      Boolean(contentType && (contentType.startsWith('audio/') || contentType.startsWith('video/')));

    if (httpErrorStatus !== null) {
      const authRequired = httpErrorStatus === 401 || httpErrorStatus === 403;
      return {
        id: `src_${Date.now()}`,
        providerId: this.id,
        canonicalUrl: input.toString(),
        title,
        mediaType,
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
          status: authRequired ? 'blocked' : 'restricted',
          code: authRequired ? 'AUTH_REQUIRED_NOT_SUPPORTED' : 'FORMAT_UNSUPPORTED',
          reasonMessage: authRequired
            ? `Remote server returned HTTP ${httpErrorStatus} (authentication or permission required).`
            : `Remote server returned HTTP ${httpErrorStatus}.`,
        },
      };
    }

    if (corsBlocked && !isMediaLike) {
      return {
        id: `src_${Date.now()}`,
        providerId: this.id,
        canonicalUrl: input.toString(),
        title,
        mediaType: 'unknown',
        transport: 'progressive',
        formats: [],
        capabilities: {
          canPlay: false,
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
            'The origin server blocked browser CORS metadata inspection. Direct downloads require CORS access from the publisher.',
        },
      };
    }

    const formatId = ext || 'direct';
    const label = `${(ext || 'MEDIA').toUpperCase()} Progressive`;

    return {
      id: `src_${Date.now()}`,
      providerId: this.id,
      canonicalUrl: input.toString(),
      title,
      creator: input.hostname,
      mediaType: mediaType === 'unknown' ? 'audio-video' : mediaType,
      transport: 'progressive',
      formats: [
        {
          id: formatId,
          label,
          container: ext || undefined,
          fileSizeBytes: contentLength,
          isMuxed: true,
          directUrl: input.toString(),
          requiresMux: false,
          mimeType: contentType ?? (mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4'),
        },
      ],
      capabilities: {
        canPlay: mediaType === 'audio' || mediaType === 'audio-video',
        canDownload: !corsBlocked,
        canResume: acceptsRanges,
        requiresMux: false,
        requiresProxy: corsBlocked,
        requiresHelper: false,
      },
      policy: corsBlocked
        ? {
            status: 'restricted',
            code: 'CORS_BLOCKED',
            reasonMessage:
              'CORS prevented streaming into OPFS. You may still be able to play this URL directly if the host allows media tags.',
          }
        : {
            status: 'allowed',
            code: 'ALLOWED',
          },
      warnings: corsBlocked
        ? ['Origin did not send Access-Control-Allow-Origin headers; OPFS download unavailable.']
        : undefined,
    };
  }
}
