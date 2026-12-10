import { db, type TrackRecord } from '@/storage/db/mediaDb';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import {
  downloadInBrowser,
  extractMediaInBrowser,
  isClientEngineSupported,
} from '@/modules/downloader/extractors/ytDlpClient';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { pickBestAudioFormat } from '@/modules/youtube/utils/youtubeFormat';
import { openOpfsWritable, readOpfsFile } from '@/storage/opfs/opfsStorage';

const RECENT_SEARCHES_KEY = 'tm_youtube_recent_searches';
const MAX_HISTORY = 30;
const DEFAULT_LIMIT = 8;

function readRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_SEARCHES_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 1);
  } catch {
    return [];
  }
}

export function getRecentYouTubeSearches(limit = DEFAULT_LIMIT): string[] {
  return readRecentSearches().slice(0, Math.max(limit, 0));
}

/** Returns the updated list (newest first) so callers can skip a re-read. */
export function addYouTubeSearchQuery(query: string): string[] {
  const normalized = query.trim();
  if (typeof window === 'undefined' || normalized.length < 2) return readRecentSearches();

  const list = [
    normalized,
    ...readRecentSearches().filter((item) => item.toLowerCase() !== normalized.toLowerCase()),
  ].slice(0, MAX_HISTORY);

  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list));
  } catch {
    // Private mode or quota: search still works, history just isn't persisted.
  }
  return list;
}

export function clearYouTubeSearchHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Nothing to clear if storage is blocked.
  }
}

const WATCH_HISTORY_KEY = 'tm_youtube_watch_history';
const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

function readWatchHistory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(WATCH_HISTORY_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string => typeof item === 'string' && VIDEO_ID_PATTERN.test(item)
    );
  } catch {
    return [];
  }
}

export function getYouTubeWatchHistory(limit = DEFAULT_LIMIT): string[] {
  return readWatchHistory().slice(0, Math.max(limit, 0));
}

/** Made for Kids videos are never tracked; unknown metadata waits until it is known. */
export function shouldRecordYouTubeWatch(
  video: Pick<YouTubeVideoItem, 'madeForKids'> | undefined
): boolean {
  return video !== undefined && video.madeForKids !== true;
}

/** Newest first, most recent watch of a video bumps it to the front. */
export function recordYouTubeWatch(videoId: string): void {
  if (typeof window === 'undefined' || !VIDEO_ID_PATTERN.test(videoId)) return;
  const list = [videoId, ...readWatchHistory().filter((item) => item !== videoId)].slice(
    0,
    MAX_HISTORY
  );
  try {
    window.localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(list));
    window.dispatchEvent(new Event('tm-watch-history-updated'));
  } catch {
    // Private mode or quota: viewing still works, history just isn't persisted.
  }
}

export function clearYouTubeWatchHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(WATCH_HISTORY_KEY);
    window.dispatchEvent(new Event('tm-watch-history-updated'));
  } catch {
    // Nothing to clear if storage is blocked.
  }
}

export function isYouTubeBookmarked(videoId: string): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return db.youtubeBookmarks
    .where('videoId')
    .equals(videoId)
    .first()
    .then(Boolean)
    .catch(() => false);
}

export async function saveYouTubeBookmark(video: YouTubeVideoItem): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const existing = await db.youtubeBookmarks.where('videoId').equals(video.videoId).first();
  if (existing) return true;

  await db.youtubeBookmarks.put({
    id: `ytbm_${video.videoId}`,
    videoId: video.videoId,
    title: video.title,
    channelTitle: video.channelTitle,
    channelId: video.channelId,
    thumbnailUrl: video.thumbnailUrl,
    durationLabel: video.durationLabel,
    metadataFetchedAt: video.metadataFetchedAt || undefined,
    addedAt: Date.now(),
  });
  return true;
}

export type YouTubeListenStage = 'extract' | 'download';

/**
 * Client-side "Listen": yt-dlp-wasm extracts audio-only, the bytes land in OPFS and the
 * unified player coordinator takes over. Cached tracks replay without another extraction.
 */
export async function listenToYouTubeVideo(
  video: YouTubeVideoItem,
  onStage?: (stage: YouTubeListenStage) => void
): Promise<void> {
  const trackId = `trk_yt_${video.videoId}`;
  const cached = await db.tracks.get(trackId);
  if (cached?.opfsKey && (await readOpfsFile(cached.opfsKey))) {
    await playerCoordinator.selectTrack(cached, [cached], {
      autoplay: true,
      origin: 'user-action',
    });
    return;
  }

  if (!isClientEngineSupported()) {
    throw new Error('This browser cannot extract audio in-page (JSPI is required).');
  }

  const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`;

  onStage?.('extract');
  const descriptor = await extractMediaInBrowser(videoUrl);
  const bestAudio = pickBestAudioFormat(descriptor.formats);
  if (!bestAudio) {
    throw new Error('No audio-only stream is available for this video.');
  }

  onStage?.('download');
  const [file] = await downloadInBrowser(videoUrl, bestAudio.id);
  if (!file) {
    throw new Error('The extractor returned no audio file.');
  }

  const extension = file.name.split('.').pop() || 'm4a';
  const opfsKey = `yt_${video.videoId}.${extension}`;
  const writable = await openOpfsWritable(opfsKey);
  try {
    await writable.write(file.data);
    await writable.close();
  } catch (err) {
    await writable.abort().catch(() => undefined);
    throw err;
  }

  const track: TrackRecord = {
    id: trackId,
    title: video.title,
    artist: video.channelTitle,
    artworkUrl: video.thumbnailUrl,
    durationSeconds: descriptor.durationSeconds,
    mimeType: file.mimeType,
    sourceType: 'opfs-file',
    sourceProviderId: 'youtube',
    opfsKey,
    fileSizeBytes: file.data.byteLength,
    rights: 'unknown',
    createdAt: Date.now(),
  };
  await db.tracks.put(track);
  await playerCoordinator.selectTrack(track, [track], {
    autoplay: true,
    origin: 'user-action',
  });
}

export async function toggleYouTubeBookmark(video: YouTubeVideoItem): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const existing = await db.youtubeBookmarks.where('videoId').equals(video.videoId).first();
  if (existing) {
    await db.youtubeBookmarks.delete(existing.id);
    return false;
  }
  await saveYouTubeBookmark(video);
  return true;
}
