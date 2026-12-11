import type { PlatformCapabilities } from '@/modules/platform/platformTypes';
import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import type { TrackRecord } from '@/storage/db/mediaDb';

export type SourceCategory =
  | 'local'
  | 'podcast'
  | 'licensed-stream'
  | 'publisher-provided'
  | 'youtube-official';

export interface PlayableItem {
  id: string;
  title: string;
  artist?: string;
  artworkUrl?: string;
  uri: string;
  mimeType?: string;
  durationSeconds?: number;
  sourceCategory: SourceCategory;
  allowedBackgroundPlayback: boolean;
  allowedNativePlayback: boolean;
}

function isRemoteHttpsUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Maps a library TrackRecord into a policy-explicit PlayableItem.
 * Default deny: unknown rights, YouTube streams, and OPFS/local files never
 * route into Android Media3 background playback.
 */
export function toPlayableItem(track: TrackRecord): PlayableItem {
  const isYoutube =
    track.id.startsWith('trk_yt_') ||
    track.sourceProviderId === 'youtube' ||
    Boolean(track.url && isYouTubeUrl(track.url));

  if (isYoutube) {
    return {
      id: track.id,
      title: track.title,
      artist: track.artist,
      artworkUrl: track.artworkUrl,
      uri: track.url ?? '',
      mimeType: track.mimeType,
      durationSeconds: track.durationSeconds,
      sourceCategory: 'youtube-official',
      allowedBackgroundPlayback: false,
      allowedNativePlayback: false,
    };
  }

  if (track.sourceType === 'opfs-file' || track.sourceType === 'local-file') {
    return {
      id: track.id,
      title: track.title,
      artist: track.artist,
      artworkUrl: track.artworkUrl,
      uri: '',
      mimeType: track.mimeType,
      durationSeconds: track.durationSeconds,
      sourceCategory: 'local',
      allowedBackgroundPlayback: false,
      allowedNativePlayback: false,
    };
  }

  const hasPermittedRights =
    track.rights === 'user-owned' ||
    track.rights === 'licensed' ||
    track.rights === 'publisher-provided';

  const sourceCategory: SourceCategory =
    track.sourceType === 'podcast' || track.sourceProviderId === 'rss-podcast'
      ? 'podcast'
      : track.rights === 'licensed'
        ? 'licensed-stream'
        : 'publisher-provided';

  const hasHttpsUri = isRemoteHttpsUrl(track.url);
  const allowed = hasPermittedRights && hasHttpsUri;

  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    artworkUrl: track.artworkUrl,
    uri: track.url ?? '',
    mimeType: track.mimeType,
    durationSeconds: track.durationSeconds,
    sourceCategory,
    allowedBackgroundPlayback: allowed,
    allowedNativePlayback: allowed,
  };
}

/**
 * Only HTTP(S)/HLS audio with explicit playback permission routes to Media3 when
 * running inside the Android APK shell.
 */
export function canRouteToNativePlayback(
  item: PlayableItem,
  caps: PlatformCapabilities
): boolean {
  if (caps.platform !== 'android-native' || !caps.nativePlayback) {
    return false;
  }
  if (item.sourceCategory === 'youtube-official' || item.sourceCategory === 'local') {
    return false;
  }
  if (!item.allowedNativePlayback || !item.allowedBackgroundPlayback) {
    return false;
  }
  return isRemoteHttpsUrl(item.uri);
}
