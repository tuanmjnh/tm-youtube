import type {
  LocalYouTubeChannelRecord,
  LocalYouTubePlaylistItemRecord,
  LocalYouTubePlaylistRecord,
  LocalYouTubeSubscriptionRecord,
} from '@/storage/db/mediaDb';
import type {
  YTChannelApiItem,
  YTPlaylistApiItem,
  YTPlaylistItemApiItem,
  YTSubscriptionApiItem,
} from '@/modules/google/youtube-data/youtubeData.types';

export function sanitizeHttpsImageUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function pickBestThumbnailUrl(
  thumbnails?: {
    default?: { url?: string };
    medium?: { url?: string };
    high?: { url?: string };
    standard?: { url?: string };
    maxres?: { url?: string };
  }
): string | undefined {
  if (!thumbnails) return undefined;
  const candidates = [
    thumbnails.medium?.url,
    thumbnails.high?.url,
    thumbnails.standard?.url,
    thumbnails.default?.url,
    thumbnails.maxres?.url,
  ];
  for (const candidate of candidates) {
    const safe = sanitizeHttpsImageUrl(candidate);
    if (safe) return safe;
  }
  return undefined;
}

export function parseIso8601DurationToLabel(iso?: string): string | undefined {
  if (!iso) return undefined;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso.trim());
  if (!match) return undefined;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  if (hours === 0 && mins === 0 && secs === 0) return undefined;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

export function mapYouTubeChannel(
  item: YTChannelApiItem,
  googleAccountSub: string,
  fetchedAt: number
): LocalYouTubeChannelRecord {
  return {
    id: `${googleAccountSub}:${item.id}`,
    channelId: item.id,
    googleAccountSub,
    title: item.snippet?.title,
    description: item.snippet?.description,
    customUrl: item.snippet?.customUrl,
    thumbnailUrl: pickBestThumbnailUrl(item.snippet?.thumbnails),
    publishedAt: item.snippet?.publishedAt,
    subscriberCount: item.statistics?.subscriberCount,
    videoCount: item.statistics?.videoCount,
    viewCount: item.statistics?.viewCount,
    uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads,
    fetchedAt,
  };
}

export function mapYouTubeSubscription(
  item: YTSubscriptionApiItem,
  googleAccountSub: string,
  orderIndex: number,
  fetchedAt: number
): LocalYouTubeSubscriptionRecord | null {
  const channelId = item.snippet?.resourceId?.channelId;
  if (!channelId) return null;
  return {
    id: `${googleAccountSub}:${item.id}`,
    subscriptionId: item.id,
    googleAccountSub,
    channelId,
    channelTitle: item.snippet?.title,
    channelDescription: item.snippet?.description,
    thumbnailUrl: pickBestThumbnailUrl(item.snippet?.thumbnails),
    subscribedAt: item.snippet?.publishedAt,
    totalItemCount: item.contentDetails?.totalItemCount,
    newItemCount: item.contentDetails?.newItemCount,
    orderIndex,
    fetchedAt,
  };
}

export function mapYouTubePlaylist(
  item: YTPlaylistApiItem,
  googleAccountSub: string,
  orderIndex: number,
  fetchedAt: number
): LocalYouTubePlaylistRecord {
  return {
    id: `${googleAccountSub}:${item.id}`,
    playlistId: item.id,
    googleAccountSub,
    title: item.snippet?.title || 'Untitled Playlist',
    description: item.snippet?.description,
    channelId: item.snippet?.channelId,
    channelTitle: item.snippet?.channelTitle,
    itemCount: item.contentDetails?.itemCount,
    privacyStatus: item.status?.privacyStatus,
    thumbnailUrl: pickBestThumbnailUrl(item.snippet?.thumbnails),
    publishedAt: item.snippet?.publishedAt,
    orderIndex,
    fetchedAt,
  };
}

export function mapYouTubePlaylistItem(
  item: YTPlaylistItemApiItem,
  googleAccountSub: string,
  playlistId: string,
  fallbackIndex: number,
  fetchedAt: number,
  durationByVideoId?: Map<string, string>
): LocalYouTubePlaylistItemRecord {
  const videoId =
    item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || undefined;
  return {
    id: `${googleAccountSub}:${playlistId}:${item.id}`,
    playlistItemId: item.id,
    googleAccountSub,
    playlistId,
    videoId,
    position: typeof item.snippet?.position === 'number' ? item.snippet.position : fallbackIndex,
    title: item.snippet?.title,
    channelTitle: item.snippet?.channelTitle,
    channelId: item.snippet?.channelId,
    thumbnailUrl: pickBestThumbnailUrl(item.snippet?.thumbnails),
    publishedAt: item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt,
    durationLabel: videoId ? durationByVideoId?.get(videoId) : undefined,
    fetchedAt,
  };
}
