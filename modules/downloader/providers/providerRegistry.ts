import { db } from '@/storage/db/mediaDb';
import { evaluateSourcePolicy } from '../policies/policyRegistry';
import { classifyDownloadUrl } from '../domain/urlClassifier';
import { DirectHttpProvider } from './directHttpProvider';
import { HlsProvider } from './hlsProvider';
import { RssPodcastProvider } from './rssPodcastProvider';
import { YtDlpProvider } from './ytDlpProvider';
import type {
  DownloadErrorCode,
  MediaSourceDescriptor,
  SourceProvider,
} from '../domain/types';

const PROVIDERS: SourceProvider[] = [
  new HlsProvider(),
  new RssPodcastProvider(),
  new DirectHttpProvider(),
  new YtDlpProvider(),
];

const TERMINAL_REASON_CODES = new Set<DownloadErrorCode>([
  'CORS_OR_NETWORK_RESTRICTION',
  'ACCESS_DENIED',
  'SOURCE_NOT_FOUND',
  'HTTP_STATUS_ERROR',
  'DRM_OR_PROTECTED_MEDIA',
  'TRANSFER_TIMEOUT',
  'YOUTUBE_OFFICIAL_PLAYER_ONLY',
  'SOURCE_DOWNLOAD_NOT_PERMITTED',
  'INVALID_URL',
  'UNSUPPORTED_PROTOCOL',
]);

function isTerminalDescriptor(descriptor: MediaSourceDescriptor): boolean {
  const inspection = descriptor.inspection;
  if (inspection) {
    if (
      inspection.status === 'blocked-by-cors' ||
      inspection.status === 'needs-native' ||
      inspection.status === 'needs-server-assisted' ||
      inspection.status === 'invalid'
    ) {
      return true;
    }
    if (inspection.diagnostics.reasonCode && TERMINAL_REASON_CODES.has(inspection.diagnostics.reasonCode)) {
      return true;
    }
  }
  return (
    descriptor.policy.code === 'CORS_BLOCKED' ||
    descriptor.policy.code === 'AUTH_REQUIRED_NOT_SUPPORTED' ||
    descriptor.policy.code === 'DRM_OR_PROTECTED_MEDIA' ||
    descriptor.policy.code === 'YOUTUBE_OFFICIAL_PLAYER_ONLY' ||
    descriptor.policy.code === 'SOURCE_DOWNLOAD_NOT_PERMITTED'
  );
}

export function listRegisteredProviders(): SourceProvider[] {
  return PROVIDERS;
}

async function defaultCheckProviderEnabled(providerId: string): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  try {
    const cfg = await db.providerConfigs.get(providerId);
    return cfg ? cfg.enabled : true;
  } catch {
    return true;
  }
}

export async function inspectMediaSource(
  rawUrl: string,
  signal: AbortSignal,
  checkProviderEnabled: (providerId: string) => Promise<boolean> = defaultCheckProviderEnabled
): Promise<MediaSourceDescriptor> {
  const policy = evaluateSourcePolicy(rawUrl);

  if (!policy.allowed || !policy.parsedUrl) {
    const reasonCode: DownloadErrorCode =
      policy.code === 'YOUTUBE_OFFICIAL_PLAYER_ONLY'
        ? 'YOUTUBE_OFFICIAL_PLAYER_ONLY'
        : policy.code === 'SOURCE_DOWNLOAD_NOT_PERMITTED'
          ? 'SOURCE_DOWNLOAD_NOT_PERMITTED'
          : policy.code === 'SOURCE_TERMS_UNKNOWN'
            ? 'SOURCE_TERMS_UNKNOWN'
            : 'INVALID_URL';

    return {
      id: `blocked_${Date.now()}`,
      providerId: 'policy-gate',
      canonicalUrl: rawUrl.trim(),
      title: 'Blocked Source',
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
        status: policy.status,
        code: policy.code,
        reasonMessage: policy.message,
      },
      warnings: policy.warnings,
      inspection: {
        status: policy.code === 'INVALID_URL' ? 'invalid' : 'unsupported',
        urlKind: classifyDownloadUrl(rawUrl),
        providerId: 'policy-gate',
        transport: 'unknown',
        downloadPath: 'none',
        canPlay: false,
        canDownload: false,
        canResume: false,
        requiresServerAssisted: false,
        diagnostics: {
          probeMethod: 'NONE',
          reasonCode,
          reasonMessage: policy.message,
        },
        warnings: policy.warnings,
      },
    };
  }

  const parsedUrl = policy.parsedUrl;
  const urlKind = classifyDownloadUrl(parsedUrl);

  // DASH manifests are explicitly classified and rejected cleanly without hitting yt-dlp.
  if (urlKind === 'dash-manifest') {
    const reasonMessage = 'DASH (.mpd) manifests are not currently supported for download.';
    return {
      id: `unsupported_${Date.now()}`,
      providerId: 'policy-gate',
      canonicalUrl: parsedUrl.toString(),
      title: 'Unsupported DASH Manifest',
      mediaType: 'unknown',
      transport: 'dash',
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
      warnings: policy.warnings,
      inspection: {
        status: 'unsupported',
        urlKind,
        providerId: 'policy-gate',
        transport: 'dash',
        downloadPath: 'none',
        canPlay: false,
        canDownload: false,
        canResume: false,
        requiresServerAssisted: false,
        diagnostics: {
          probeMethod: 'NONE',
          reasonCode: 'UNSUPPORTED_MEDIA_TYPE',
          reasonMessage,
        },
        warnings: policy.warnings,
      },
    };
  }

  const provider = PROVIDERS.find((p) => p.match(parsedUrl));
  if (!provider) {
    const reasonMessage =
      urlKind === 'unknown'
        ? 'This URL does not look like a supported media file, playlist, or content page.'
        : 'No provider can handle this URL.';
    return {
      id: `unsupported_${Date.now()}`,
      providerId: 'policy-gate',
      canonicalUrl: parsedUrl.toString(),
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
        requiresHelper: false,
      },
      policy: {
        status: 'blocked',
        code: 'FORMAT_UNSUPPORTED',
        reasonMessage,
      },
      warnings: policy.warnings,
      inspection: {
        status: 'unsupported',
        urlKind,
        providerId: 'policy-gate',
        transport: 'unknown',
        downloadPath: 'none',
        canPlay: false,
        canDownload: false,
        canResume: false,
        requiresServerAssisted: false,
        diagnostics: {
          probeMethod: 'NONE',
          reasonCode: 'UNSUPPORTED_MEDIA_TYPE',
          reasonMessage,
        },
        warnings: policy.warnings,
      },
    };
  }

  const isEnabled = await checkProviderEnabled(provider.id);
  if (!isEnabled) {
    const reasonMessage = `${provider.displayName} is currently disabled in Settings → Providers.`;
    return {
      id: `disabled_${Date.now()}`,
      providerId: provider.id,
      canonicalUrl: parsedUrl.toString(),
      title: provider.displayName,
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
        status: 'blocked',
        code: 'SOURCE_DOWNLOAD_NOT_PERMITTED',
        reasonMessage,
      },
      warnings: policy.warnings,
      inspection: {
        status: 'unsupported',
        urlKind,
        providerId: provider.id,
        transport: 'unknown',
        downloadPath: 'none',
        canPlay: false,
        canDownload: false,
        canResume: false,
        requiresServerAssisted: false,
        diagnostics: {
          probeMethod: 'NONE',
          reasonCode: 'SOURCE_DOWNLOAD_NOT_PERMITTED',
          reasonMessage,
        },
        warnings: policy.warnings,
      },
    };
  }

  // Run the matched provider. Terminal statuses (CORS blocked, 401/403/404, DRM, timeout)
  // must NEVER silently fall through to yt-dlp.
  let descriptor = await provider.inspect(parsedUrl, signal);
  if (
    descriptor.formats.length === 0 &&
    !isTerminalDescriptor(descriptor) &&
    provider.id !== 'direct-http' &&
    provider.id !== 'hls'
  ) {
    for (const fallback of PROVIDERS) {
      if (fallback === provider || !fallback.match(parsedUrl)) continue;
      if (!(await checkProviderEnabled(fallback.id))) continue;
      const candidate = await fallback.inspect(parsedUrl, signal);
      if (candidate.formats.length > 0 || isTerminalDescriptor(candidate)) {
        descriptor = candidate;
        break;
      }
    }
  }

  if (policy.warnings.length > 0) {
    descriptor.warnings = [...(descriptor.warnings ?? []), ...policy.warnings];
    if (descriptor.inspection) {
      descriptor.inspection.warnings = [
        ...descriptor.inspection.warnings,
        ...policy.warnings,
      ];
    }
  }

  return descriptor;
}
