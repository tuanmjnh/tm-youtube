import type { GoogleCacheResourceType } from '@/storage/db/mediaDb';

export const GOOGLE_CACHE_TTL_MS: Record<GoogleCacheResourceType | 'identity', number> = {
  identity: 7 * 24 * 60 * 60 * 1000, // 7 days display cache only
  channel: 24 * 60 * 60 * 1000, // 24 hours
  subscriptions: 6 * 60 * 60 * 1000, // 6 hours
  playlists: 6 * 60 * 60 * 1000, // 6 hours
  'playlist-items': 30 * 60 * 1000, // 30 minutes
  'video-details': 24 * 60 * 60 * 1000, // 24 hours
};

export function makeCacheMetaId(
  googleAccountSub: string,
  resourceType: GoogleCacheResourceType,
  resourceId?: string
): string {
  return `${googleAccountSub}:${resourceType}:${resourceId ?? 'all'}`;
}

export function isCacheStale(expiresAt?: number, now = Date.now()): boolean {
  if (!expiresAt || !Number.isFinite(expiresAt)) return true;
  return now >= expiresAt;
}
