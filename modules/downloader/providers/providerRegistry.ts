import { db } from '@/storage/db/mediaDb';
import { evaluateSourcePolicy } from '../policies/policyRegistry';
import { DirectHttpProvider } from './directHttpProvider';
import { HlsProvider } from './hlsProvider';
import { RssPodcastProvider } from './rssPodcastProvider';
import type { MediaSourceDescriptor, SourceProvider } from '../domain/types';

const PROVIDERS: SourceProvider[] = [
  new HlsProvider(),
  new RssPodcastProvider(),
  new DirectHttpProvider(),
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
      providerId: policy.code === 'YOUTUBE_OFFICIAL_PLAYER_ONLY' ? 'youtube' : 'policy-gate',
      canonicalUrl: rawUrl.trim(),
      title: policy.code === 'YOUTUBE_OFFICIAL_PLAYER_ONLY' ? 'YouTube Video (Official Player Only)' : 'Blocked Source',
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
  const provider = PROVIDERS.find((p) => p.match(parsedUrl)) ?? PROVIDERS[PROVIDERS.length - 1];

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

  const descriptor = await provider.inspect(parsedUrl, signal);

  if (policy.warnings.length > 0) {
    descriptor.warnings = [...(descriptor.warnings ?? []), ...policy.warnings];
  }

  return descriptor;
}
