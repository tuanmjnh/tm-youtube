import { resolveApiUrl } from '@/modules/platform/api/apiClient';
import {
  assertNetworkModeAllowsUrl,
  isClientOnlyNetworkMode,
  isServerAssistedConfigured,
} from '../policies/networkMode';
import { classifyDownloadUrl, redactErrorMessage } from '../domain/urlClassifier';
import type {
  DownloadErrorCode,
  DownloadSupportStatus,
  MediaSourceDescriptor,
  ProviderCapabilities,
  SourceProvider,
} from '../domain/types';

/**
 * Resolves content pages that are not direct media files or manifests (Vimeo, SoundCloud, etc.)
 * through the yt-dlp extractor: in the browser when JSPI is available, or on the server only
 * when Server-assisted mode is explicitly enabled and configured.
 */
export class YtDlpProvider implements SourceProvider {
  id = 'yt-dlp';
  displayName = 'yt-dlp Extractor';
  description = 'yt-dlp extraction in the browser, with an optional server-assisted mode.';

  match(input: URL): boolean {
    return classifyDownloadUrl(input) === 'content-page';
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
    const serverConfigured = isServerAssistedConfigured();

    if (isClientEngineSupported()) {
      try {
        const descriptor = await extractMediaInBrowser(input.toString());
        if (!descriptor.inspection) {
          descriptor.inspection = {
            status: descriptor.capabilities.canDownload ? 'supported' : 'unsupported',
            urlKind: 'content-page',
            providerId: this.id,
            transport: 'extractor',
            downloadPath: descriptor.capabilities.canDownload ? 'browser-extractor' : 'none',
            canPlay: descriptor.capabilities.canPlay,
            canDownload: descriptor.capabilities.canDownload,
            canResume: descriptor.capabilities.canResume,
            requiresServerAssisted: false,
            diagnostics: {
              probeMethod: 'EXTRACTOR',
              reasonCode: descriptor.capabilities.canDownload ? undefined : 'EXTRACTOR_UNAVAILABLE',
              reasonMessage: descriptor.policy.reasonMessage
                ? redactErrorMessage(descriptor.policy.reasonMessage)
                : undefined,
            },
            warnings: descriptor.warnings ?? [],
          };
        }
        return descriptor;
      } catch (error) {
        if (isClientOnlyNetworkMode()) {
          const message = redactErrorMessage(error instanceof Error ? error.message : String(error));
          return unavailableSource(input, {
            engine: 'client',
            status: serverConfigured ? 'needs-server-assisted' : 'unsupported',
            reasonCode: 'EXTRACTOR_UNAVAILABLE',
            requiresServerAssisted: serverConfigured,
            reason: serverConfigured
              ? `In-browser extraction failed in Client-only mode (${message}). Enable Server-assisted mode in Downloads → Network, or use a direct media file URL.`
              : `In-browser extraction failed in Client-only mode (${message}). Use a direct media file URL with CORS support.`,
          });
        }
        console.warn('yt-dlp in-browser extraction failed, falling back to the server:', error);
      }
    } else if (isClientOnlyNetworkMode()) {
      return unavailableSource(input, {
        engine: 'client',
        status: serverConfigured ? 'needs-server-assisted' : 'unsupported',
        reasonCode: 'CLIENT_ENGINE_UNSUPPORTED',
        requiresServerAssisted: serverConfigured,
        reason: serverConfigured
          ? 'Client-only mode does not use the server extractor. This browser lacks the in-browser engine (JSPI). Use a direct media file URL, or enable Server-assisted mode in Downloads → Network.'
          : 'This browser lacks the in-browser extractor engine (JSPI) and no server-assisted API is configured. Use a direct media file URL with CORS support.',
      });
    }

    return inspectOnServer(input, signal);
  }
}

async function inspectOnServer(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
  if (isClientOnlyNetworkMode()) {
    return unavailableSource(input, {
      engine: 'client',
      status: isServerAssistedConfigured() ? 'needs-server-assisted' : 'unsupported',
      reasonCode: 'SERVER_ASSISTED_DISABLED',
      requiresServerAssisted: isServerAssistedConfigured(),
      reason: 'Server-assisted inspection is disabled in Client-only mode.',
    });
  }

  const endpoint = resolveApiUrl('/api/downloader/inspect');
  if (!endpoint) {
    return unavailableSource(input, {
      engine: 'client',
      status: 'unsupported',
      reasonCode: 'SERVER_ASSISTED_UNCONFIGURED',
      requiresServerAssisted: false,
      reason:
        'Extraction needs a configured API service, and this build has none. Use a direct media file URL instead.',
    });
  }

  assertNetworkModeAllowsUrl(endpoint);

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
    return unavailableSource(input, {
      engine: 'server',
      status: 'unsupported',
      reasonCode: 'EXTRACTOR_UNAVAILABLE',
      requiresServerAssisted: false,
      httpStatus: res.status,
      reason: redactErrorMessage(
        payload?.error ??
          'The extractor could not read this URL. Paste a direct media file URL instead.'
      ),
    });
  }

  if (!payload.inspection) {
    payload.inspection = {
      status: payload.capabilities.canDownload ? 'supported' : 'unsupported',
      urlKind: 'content-page',
      providerId: 'yt-dlp',
      transport: 'extractor',
      downloadPath: payload.capabilities.canDownload ? 'server-assisted' : 'none',
      canPlay: payload.capabilities.canPlay,
      canDownload: payload.capabilities.canDownload,
      canResume: payload.capabilities.canResume,
      requiresServerAssisted: false,
      diagnostics: {
        probeMethod: 'EXTRACTOR',
        httpStatus: res.status,
      },
      warnings: payload.warnings ?? [],
    };
  }

  return payload;
}

function unavailableSource(
  input: URL,
  options: {
    engine: 'client' | 'server';
    status: DownloadSupportStatus;
    reasonCode: DownloadErrorCode;
    requiresServerAssisted: boolean;
    reason: string;
    httpStatus?: number;
  }
): MediaSourceDescriptor {
  return {
    id: `src_${Date.now()}`,
    providerId: 'yt-dlp',
    engine: options.engine,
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
      requiresHelper: options.requiresServerAssisted,
    },
    policy: {
      status: 'restricted',
      code: 'EXTRACTOR_UNAVAILABLE',
      reasonMessage: options.reason,
    },
    inspection: {
      status: options.status,
      urlKind: 'content-page',
      providerId: 'yt-dlp',
      transport: 'extractor',
      downloadPath: 'none',
      canPlay: false,
      canDownload: false,
      canResume: false,
      requiresServerAssisted: options.requiresServerAssisted,
      diagnostics: {
        probeMethod: 'EXTRACTOR',
        httpStatus: options.httpStatus,
        reasonCode: options.reasonCode,
        reasonMessage: options.reason,
      },
      warnings: [],
    },
  };
}
