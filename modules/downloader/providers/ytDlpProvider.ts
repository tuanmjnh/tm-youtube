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
import type { YtDlpRuntimeErrorCode } from '../extractors/ytDlpClient';

function toDownloadErrorCode(code: YtDlpRuntimeErrorCode | null | undefined): DownloadErrorCode {
  switch (code) {
    case 'CLIENT_ENGINE_UNSUPPORTED':
      return 'CLIENT_ENGINE_UNSUPPORTED';
    case 'ENGINE_INITIALIZATION_FAILED':
    case 'ENGINE_ASSET_LOAD_FAILED':
    case 'WORKER_INITIALIZATION_FAILED':
    case 'WASM_INITIALIZATION_FAILED':
    case 'PYODIDE_INITIALIZATION_FAILED':
    case 'FFMPEG_INITIALIZATION_FAILED':
    case 'EXTRACTION_PROXY_NOT_CONFIGURED':
    case 'EXTRACTION_PROXY_INVALID':
    case 'EXTRACTION_PROXY_UNAVAILABLE':
    case 'SOURCE_CORS_RESTRICTED':
    case 'SOURCE_NETWORK_ERROR':
    case 'SOURCE_AUTH_REQUIRED':
    case 'SOURCE_ACCESS_DENIED':
    case 'SOURCE_UNSUPPORTED':
      return code;
    case 'YOUTUBE_AUTH_REQUIRED':
      return 'SOURCE_AUTH_REQUIRED';
    case 'YOUTUBE_BOT_CHALLENGE':
      return 'ACCESS_DENIED';
    case 'SERVER_ASSISTED_DISABLED':
      return 'SERVER_ASSISTED_DISABLED';
    default:
      return 'EXTRACTOR_UNAVAILABLE';
  }
}

function parseErrorCodeFromMessage(message: string): YtDlpRuntimeErrorCode | null {
  const colonIdx = message.indexOf(':');
  if (colonIdx <= 0) return null;
  const prefix = message.slice(0, colonIdx).trim();
  if (/^[A-Z0-9_]+$/.test(prefix)) {
    return prefix as YtDlpRuntimeErrorCode;
  }
  return null;
}

function formatClientErrorReason(
  code: DownloadErrorCode,
  safeMessage: string,
  serverConfigured: boolean
): { status: DownloadSupportStatus; requiresServerAssisted: boolean; reason: string } {
  const serverSuffix = serverConfigured
    ? ' You can explicitly enable Server-assisted mode in Downloads → Network, or use a direct media file URL.'
    : ' Use a direct media file URL with CORS support.';

  switch (code) {
    case 'CLIENT_ENGINE_UNSUPPORTED':
      return {
        status: serverConfigured ? 'needs-server-assisted' : 'unsupported',
        requiresServerAssisted: serverConfigured,
        reason: serverConfigured
          ? 'Client-only mode does not use the server extractor. This browser lacks the WebAssembly JSPI APIs required for the in-browser engine. Use a direct media file URL, or enable Server-assisted mode in Downloads → Network.'
          : 'This browser lacks the WebAssembly JSPI APIs required for the in-browser engine, and no server-assisted API is configured. Use a direct media file URL with CORS support.',
      };
    case 'EXTRACTION_PROXY_NOT_CONFIGURED':
      return {
        status: serverConfigured ? 'needs-server-assisted' : 'blocked-by-cors',
        requiresServerAssisted: serverConfigured,
        reason: `This source requires a CORS proxy in Client-only mode, and none is configured (${safeMessage}).${serverSuffix}`,
      };
    case 'EXTRACTION_PROXY_INVALID':
      return {
        status: 'unsupported',
        requiresServerAssisted: false,
        reason: `Configured extraction proxy URL is invalid (${safeMessage}). Set NEXT_PUBLIC_YTDLP_PROXY_URL to a valid HTTPS URL (or loopback HTTP for local development).`,
      };
    case 'EXTRACTION_PROXY_UNAVAILABLE':
      return {
        status: serverConfigured ? 'needs-server-assisted' : 'blocked-by-cors',
        requiresServerAssisted: serverConfigured,
        reason: `The configured extraction proxy is unavailable or rejected the request (${safeMessage}).${serverSuffix}`,
      };
    case 'SOURCE_CORS_RESTRICTED':
      return {
        status: serverConfigured ? 'needs-server-assisted' : 'blocked-by-cors',
        requiresServerAssisted: serverConfigured,
        reason: `The browser engine is supported, but this source blocks direct cross-origin browser requests (${safeMessage}).${serverSuffix}`,
      };
    case 'SOURCE_ACCESS_DENIED':
    case 'SOURCE_AUTH_REQUIRED':
      return {
        status: 'unsupported',
        requiresServerAssisted: false,
        reason: `The source denied access or requires authentication (${safeMessage}).`,
      };
    case 'SOURCE_UNSUPPORTED':
      return {
        status: 'unsupported',
        requiresServerAssisted: false,
        reason: `This URL is not supported by the in-browser extractor (${safeMessage}).`,
      };
    case 'SOURCE_NETWORK_ERROR':
      return {
        status: 'unsupported',
        requiresServerAssisted: false,
        reason: `Network error while contacting the source from the browser (${safeMessage}).`,
      };
    case 'WORKER_INITIALIZATION_FAILED':
    case 'WASM_INITIALIZATION_FAILED':
    case 'PYODIDE_INITIALIZATION_FAILED':
    case 'FFMPEG_INITIALIZATION_FAILED':
    case 'ENGINE_ASSET_LOAD_FAILED':
    case 'ENGINE_INITIALIZATION_FAILED':
      return {
        status: serverConfigured ? 'needs-server-assisted' : 'unsupported',
        requiresServerAssisted: serverConfigured,
        reason: `Your browser supports JSPI, but the in-browser engine failed to initialize (${code}: ${safeMessage}). Retry initialization in Settings → Providers.${serverSuffix}`,
      };
    default:
      return {
        status: serverConfigured ? 'needs-server-assisted' : 'unsupported',
        requiresServerAssisted: serverConfigured,
        reason: `In-browser extraction failed in Client-only mode (${safeMessage}).${serverSuffix}`,
      };
  }
}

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
    const {
      hasJspiSupport,
      getClientEngineStatus,
      getClientEngineErrorCode,
      extractMediaInBrowser,
    } = await import('../extractors/ytDlpClient');
    const serverConfigured = isServerAssistedConfigured();

    // Decouple browser capability (JSPI) from engine initialization state.
    if (!hasJspiSupport()) {
      if (isClientOnlyNetworkMode()) {
        const formatted = formatClientErrorReason(
          'CLIENT_ENGINE_UNSUPPORTED',
          'Browser lacks WebAssembly JSPI APIs.',
          serverConfigured
        );
        return unavailableSource(input, {
          engine: 'client',
          status: formatted.status,
          reasonCode: 'CLIENT_ENGINE_UNSUPPORTED',
          requiresServerAssisted: formatted.requiresServerAssisted,
          reason: formatted.reason,
        });
      }
      return inspectOnServer(input, signal);
    }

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
        const rawMessage = error instanceof Error ? error.message : String(error);
        const safeMessage = redactErrorMessage(rawMessage);
        const engineStatus = getClientEngineStatus();
        const parsedCode = parseErrorCodeFromMessage(rawMessage);
        const effectiveCode = toDownloadErrorCode(
          parsedCode ?? (engineStatus === 'failed' ? getClientEngineErrorCode() : null)
        );
        // Never report CLIENT_ENGINE_UNSUPPORTED when JSPI is actually present.
        const nonFalseCode: DownloadErrorCode =
          effectiveCode === 'CLIENT_ENGINE_UNSUPPORTED'
            ? 'ENGINE_INITIALIZATION_FAILED'
            : effectiveCode;
        const formatted = formatClientErrorReason(nonFalseCode, safeMessage, serverConfigured);

        return unavailableSource(input, {
          engine: 'client',
          status: formatted.status,
          reasonCode: nonFalseCode,
          requiresServerAssisted: formatted.requiresServerAssisted,
          reason: formatted.reason,
        });
      }
      console.warn('yt-dlp in-browser extraction failed, falling back to the server:', error);
    }

    return inspectOnServer(input, signal);
  }
}

async function inspectOnServer(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor> {
  if (isClientOnlyNetworkMode()) {
    const serverConfigured = isServerAssistedConfigured();
    return unavailableSource(input, {
      engine: 'client',
      status: serverConfigured ? 'needs-server-assisted' : 'unsupported',
      reasonCode: 'SERVER_ASSISTED_DISABLED',
      requiresServerAssisted: serverConfigured,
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
      requiresProxy:
        options.reasonCode === 'EXTRACTION_PROXY_NOT_CONFIGURED' ||
        options.reasonCode === 'EXTRACTION_PROXY_UNAVAILABLE' ||
        options.reasonCode === 'SOURCE_CORS_RESTRICTED',
      requiresHelper: options.requiresServerAssisted,
    },
    policy: {
      status: 'restricted',
      code:
        options.reasonCode === 'SOURCE_CORS_RESTRICTED' ||
        options.reasonCode === 'EXTRACTION_PROXY_NOT_CONFIGURED' ||
        options.reasonCode === 'EXTRACTION_PROXY_UNAVAILABLE'
          ? 'CORS_BLOCKED'
          : 'EXTRACTOR_UNAVAILABLE',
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
