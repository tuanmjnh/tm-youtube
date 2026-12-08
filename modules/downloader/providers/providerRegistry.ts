import { db } from '@/storage/db/mediaDb';
import { evaluateSourcePolicy } from '../policies/policyRegistry';
import { DirectHttpProvider } from './directHttpProvider';
import { HlsProvider } from './hlsProvider';
import { RssPodcastProvider } from './rssPodcastProvider';
import { YtDlpProvider } from './ytDlpProvider';
import type { MediaSourceDescriptor, SourceProvider } from '../domain/types';

const PROVIDERS: SourceProvider[] = [
  new HlsProvider(),
  new RssPodcastProvider(),
  new DirectHttpProvider(),
  new YtDlpProvider(),
];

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
    };
  }

  const parsedUrl = policy.parsedUrl;
  const provider = PROVIDERS.find((p) => p.match(parsedUrl));
  if (!provider) {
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
        reasonMessage: 'No provider can handle this URL.',
      },
      warnings: policy.warnings,
    };
  }

  const isEnabled = await checkProviderEnabled(provider.id);
  if (!isEnabled) {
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
        reasonMessage: `${provider.displayName} is currently disabled in Settings → Providers.`,
      },
      warnings: policy.warnings,
    };
  }

  // Providers that match everything (Direct HTTP) can still report "no media found";
  // fall through so the yt-dlp extractor gets a turn on site pages.
  let descriptor = await provider.inspect(parsedUrl, signal);
  if (descriptor.formats.length === 0) {
    for (const fallback of PROVIDERS) {
      if (fallback === provider || !fallback.match(parsedUrl)) continue;
      const candidate = await fallback.inspect(parsedUrl, signal);
      if (candidate.formats.length > 0) {
        descriptor = candidate;
        break;
      }
    }
  }

  if (policy.warnings.length > 0) {
    descriptor.warnings = [...(descriptor.warnings ?? []), ...policy.warnings];
  }

  return descriptor;
}
