import { sanitizeFilename } from '@/lib/formatters';
import {
  classifyDownloadUrl,
  extractPathExtension,
  filenameFromUrlPathname,
  isAudioExtension,
  isDirectMediaExtension,
  isVideoExtension,
  redactErrorMessage,
  sanitizeContentDispositionFilename,
} from '../domain/urlClassifier';
import type {
  DownloadErrorCode,
  DownloadInspectionResult,
  MediaSourceDescriptor,
  ProviderCapabilities,
  SourceProvider,
} from '../domain/types';

const PROBE_TIMEOUT_MS = 10_000;

function inferExtension(url: URL, contentType?: string | null): string {
  const pathExt = extractPathExtension(url);
  if (contentType) {
    const ct = contentType.toLowerCase();
    if (ct.includes('audio/mpeg') || ct.includes('audio/mp3')) return 'mp3';
    if (ct.includes('audio/mp4') || ct.includes('audio/x-m4a')) return 'm4a';
    if (ct.includes('audio/aac')) return 'aac';
    if (ct.includes('audio/ogg')) return 'ogg';
    if (ct.includes('audio/opus')) return 'opus';
    if (ct.includes('audio/wav') || ct.includes('audio/x-wav')) return 'wav';
    if (ct.includes('audio/flac')) return 'flac';
    if (ct.includes('audio/webm')) return 'weba';
    if (ct.includes('video/mp4')) return 'mp4';
    if (ct.includes('video/webm')) return 'webm';
    if (ct.includes('video/quicktime')) return 'mov';
    if (ct.includes('video/x-matroska')) return 'mkv';
    if (ct.includes('video/ogg')) return 'ogg';
  }
  return pathExt;
}

function inferMediaType(
  ext: string,
  contentType?: string | null
): 'audio' | 'video' | 'audio-video' | 'unknown' {
  const ct = contentType?.toLowerCase() ?? '';
  if (ct.startsWith('audio/')) return 'audio';
  if (ct.startsWith('video/')) return 'audio-video';
  if (isAudioExtension(ext)) return 'audio';
  if (isVideoExtension(ext)) return 'audio-video';
  return 'unknown';
}

function isDefinitelyNonMediaContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const ct = contentType.toLowerCase().split(';')[0].trim();
  return (
    ct === 'text/html' ||
    ct === 'application/xhtml+xml' ||
    ct === 'application/json' ||
    ct === 'text/plain' ||
    ct === 'application/xml' ||
    ct === 'text/xml'
  );
}

function parseContentLength(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value.trim())) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function createProbeController(callerSignal: AbortSignal, timeoutMs: number): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort(callerSignal.reason);
  if (callerSignal.aborted) {
    controller.abort(callerSignal.reason);
  } else {
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Probe timed out', 'TimeoutError'));
  }, timeoutMs);

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal.removeEventListener('abort', onCallerAbort);
    },
  };
}

export class DirectHttpProvider implements SourceProvider {
  id = 'direct-http';
  displayName = 'Direct HTTP(S) Media';
  description = 'Direct progressive audio/video file URLs with browser CORS support.';

  match(input: URL): boolean {
    const ext = extractPathExtension(input);
    return isDirectMediaExtension(ext);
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
    const urlKind = classifyDownloadUrl(input);
    let contentType: string | null = null;
    let contentDisposition: string | null = null;
    let contentLength: number | undefined;
    let acceptsRanges = false;
    let corsBlocked = false;
    let timedOut = false;
    let httpStatus: number | undefined;
    let httpErrorStatus: number | null = null;
    let probeMethod: DownloadInspectionResult['diagnostics']['probeMethod'] = 'HEAD';
    let corsReadable: boolean | undefined;

    const probe = createProbeController(signal, PROBE_TIMEOUT_MS);

    try {
      const headRes = await fetch(input.toString(), {
        method: 'HEAD',
        mode: 'cors',
        signal: probe.controller.signal,
      });

      httpStatus = headRes.status;
      corsReadable = true;

      if (headRes.ok || headRes.status === 206) {
        contentType = headRes.headers.get('content-type');
        contentDisposition = headRes.headers.get('content-disposition');
        contentLength = parseContentLength(headRes.headers.get('content-length'));
        acceptsRanges = Boolean(headRes.headers.get('accept-ranges')?.toLowerCase().includes('bytes'));
      } else if (headRes.status === 405 || headRes.status === 501) {
        // Only fall back to Range GET when HEAD is explicitly disallowed/unimplemented.
        probeMethod = 'RANGE_GET';
        const rangeProbe = createProbeController(signal, PROBE_TIMEOUT_MS);
        try {
          const rangeRes = await fetch(input.toString(), {
            method: 'GET',
            headers: { Range: 'bytes=0-1' },
            mode: 'cors',
            signal: rangeProbe.controller.signal,
          });
          httpStatus = rangeRes.status;
          corsReadable = true;

          // Abort/cancel body immediately — especially if server ignored Range and returned 200.
          if (rangeRes.status === 200) {
            rangeProbe.controller.abort();
          }
          await rangeRes.body?.cancel().catch(() => undefined);

          if (rangeRes.status === 206) {
            contentType = rangeRes.headers.get('content-type');
            contentDisposition = rangeRes.headers.get('content-disposition');
            const contentRange = rangeRes.headers.get('content-range');
            if (contentRange) {
              const match = contentRange.match(/\/(\d+)$/);
              if (match) contentLength = parseContentLength(match[1]);
              acceptsRanges = true;
            } else {
              contentLength = parseContentLength(rangeRes.headers.get('content-length'));
            }
          } else if (rangeRes.ok) {
            contentType = rangeRes.headers.get('content-type');
            contentDisposition = rangeRes.headers.get('content-disposition');
            contentLength = parseContentLength(rangeRes.headers.get('content-length'));
            acceptsRanges = false;
          } else {
            httpErrorStatus = rangeRes.status;
          }
        } catch (rangeErr) {
          if (signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          if (rangeProbe.didTimeout()) {
            timedOut = true;
          } else {
            corsBlocked = true;
            corsReadable = false;
          }
          void rangeErr;
        } finally {
          rangeProbe.cleanup();
        }
      } else {
        // Do not retry 401/403/404/5xx with Range GET.
        httpErrorStatus = headRes.status;
      }
    } catch (err) {
      if (signal.aborted) {
        throw err instanceof DOMException && err.name === 'AbortError'
          ? err
          : new DOMException('Aborted', 'AbortError');
      }
      if (probe.didTimeout()) {
        timedOut = true;
        corsReadable = false;
      } else {
        corsBlocked = true;
        corsReadable = false;
      }
    } finally {
      probe.cleanup();
    }

    const headerFilename = sanitizeContentDispositionFilename(contentDisposition);
    const pathFilename = filenameFromUrlPathname(input, `media-${Date.now()}`);
    const chosenFilename = headerFilename ?? pathFilename;
    const title = sanitizeFilename(chosenFilename.replace(/\.[^.]+$/, ''), 'Direct Media');
    const ext = inferExtension(input, contentType);
    const mediaType = inferMediaType(ext, contentType);

    if (contentType && isDefinitelyNonMediaContentType(contentType)) {
      const reasonMessage = `This URL returned ${contentType.split(';')[0]}, not a media file.`;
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
          reasonMessage,
        },
        inspection: {
          status: 'unsupported',
          urlKind,
          providerId: this.id,
          transport: 'unknown',
          downloadPath: 'none',
          canPlay: false,
          canDownload: false,
          canResume: false,
          requiresServerAssisted: false,
          diagnostics: {
            probeMethod,
            corsReadable,
            httpStatus,
            contentType: contentType ?? undefined,
            acceptRanges: false,
            reasonCode: 'UNSUPPORTED_MEDIA_TYPE',
            reasonMessage,
          },
          warnings: [],
        },
      };
    }

    if (timedOut) {
      const reasonMessage = 'Probing the remote server timed out before headers were received.';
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
          status: 'restricted',
          code: 'CORS_BLOCKED',
          reasonMessage,
        },
        inspection: {
          status: 'unsupported',
          urlKind,
          providerId: this.id,
          transport: 'progressive',
          downloadPath: 'none',
          canPlay: false,
          canDownload: false,
          canResume: false,
          requiresServerAssisted: false,
          diagnostics: {
            probeMethod,
            corsReadable: false,
            acceptRanges: false,
            reasonCode: 'TRANSFER_TIMEOUT',
            reasonMessage,
          },
          warnings: [reasonMessage],
        },
      };
    }

    if (httpErrorStatus !== null) {
      const authRequired = httpErrorStatus === 401 || httpErrorStatus === 403;
      const notFound = httpErrorStatus === 404;
      const reasonCode: DownloadErrorCode = authRequired
        ? 'ACCESS_DENIED'
        : notFound
          ? 'SOURCE_NOT_FOUND'
          : 'HTTP_STATUS_ERROR';
      const reasonMessage = redactErrorMessage(
        authRequired
          ? `Remote server returned HTTP ${httpErrorStatus} (authentication or permission required).`
          : `Remote server returned HTTP ${httpErrorStatus}.`
      );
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
          reasonMessage,
        },
        inspection: {
          status: 'unsupported',
          urlKind,
          providerId: this.id,
          transport: 'progressive',
          downloadPath: 'none',
          canPlay: false,
          canDownload: false,
          canResume: false,
          requiresServerAssisted: false,
          diagnostics: {
            probeMethod,
            corsReadable,
            httpStatus: httpErrorStatus,
            contentType: contentType ?? undefined,
            acceptRanges: false,
            reasonCode,
            reasonMessage,
          },
          warnings: [],
        },
      };
    }

    const isMediaLike =
      mediaType !== 'unknown' ||
      Boolean(contentType && (contentType.toLowerCase().startsWith('audio/') || contentType.toLowerCase().startsWith('video/')));

    if (corsBlocked && !isMediaLike) {
      const reasonMessage =
        'Browser CORS or network restrictions blocked reading headers from this origin. Changing hosting will not grant CORS access.';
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
          requiresProxy: false,
          requiresHelper: false,
        },
        policy: {
          status: 'restricted',
          code: 'CORS_BLOCKED',
          reasonMessage,
        },
        inspection: {
          status: 'blocked-by-cors',
          urlKind,
          providerId: this.id,
          transport: 'progressive',
          downloadPath: 'none',
          canPlay: false,
          canDownload: false,
          canResume: false,
          requiresServerAssisted: false,
          diagnostics: {
            probeMethod,
            corsReadable: false,
            acceptRanges: false,
            reasonCode: 'CORS_OR_NETWORK_RESTRICTION',
            reasonMessage,
          },
          warnings: [reasonMessage],
        },
      };
    }

    const formatId = ext || 'direct';
    const label = `${(ext || 'MEDIA').toUpperCase()} Progressive`;
    const corsReason =
      'CORS or network restrictions prevented the browser from reading this file into OPFS. You may still be able to play it directly, or use Android Native Direct when available.';

    const warnings: string[] = [];
    if (corsBlocked) {
      warnings.push(corsReason);
    } else if (httpStatus === 200 && probeMethod === 'RANGE_GET') {
      warnings.push('Origin did not honor Range requests; download will run without resume.');
    }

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
          suggestedFilename: headerFilename ?? undefined,
        },
      ],
      capabilities: {
        canPlay: mediaType === 'audio' || mediaType === 'audio-video',
        canDownload: !corsBlocked,
        canResume: acceptsRanges,
        requiresMux: false,
        requiresProxy: false,
        requiresHelper: false,
      },
      policy: corsBlocked
        ? {
            status: 'restricted',
            code: 'CORS_BLOCKED',
            reasonMessage: corsReason,
          }
        : {
            status: 'allowed',
            code: 'ALLOWED',
          },
      warnings: warnings.length > 0 ? warnings : undefined,
      inspection: {
        status: corsBlocked ? 'blocked-by-cors' : 'supported',
        urlKind,
        providerId: this.id,
        transport: 'progressive',
        downloadPath: corsBlocked ? 'none' : 'browser-direct',
        canPlay: mediaType === 'audio' || mediaType === 'audio-video',
        canDownload: !corsBlocked,
        canResume: acceptsRanges,
        requiresServerAssisted: false,
        diagnostics: {
          probeMethod,
          corsReadable,
          httpStatus,
          contentType: contentType ?? undefined,
          acceptRanges: acceptsRanges,
          reasonCode: corsBlocked ? 'CORS_OR_NETWORK_RESTRICTION' : undefined,
          reasonMessage: corsBlocked ? corsReason : undefined,
        },
        warnings,
      },
    };
  }
}
