import { formatDuration } from '@/lib/formatters';
import type { MediaFormatDescriptor } from '@/modules/downloader/domain/types';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';

export const YOUTUBE_REGION_BY_LOCALE: Record<'vi' | 'en', string> = {
  vi: 'VN',
  en: 'US',
};

/** Highest-bitrate audio-only stream; muxed formats carry video and are useless for Listen. */
export function pickBestAudioFormat(
  formats: MediaFormatDescriptor[]
): MediaFormatDescriptor | undefined {
  const audioRank = (format: MediaFormatDescriptor) =>
    format.container?.startsWith('m4a') || format.container?.startsWith('mp4') ? 1 : 0;
  return formats
    .filter((format) => format.audioCodec && !format.videoCodec)
    // MP4/AAC first: Safari with JSPI still plays opus-in-webm poorly.
    .sort((a, b) => audioRank(b) - audioRank(a) || (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
}

export function youtubeWatchHref(videoId: string): string {
  return `/?v=${encodeURIComponent(videoId)}`;
}

/** In-place selection that keeps the current search params (`q`, filters). */
export function youtubePlayerHref(videoId: string, currentSearch?: string): string {
  const params = new URLSearchParams(currentSearch ?? '');
  params.set('v', videoId);
  return `/?${params.toString()}`;
}

export function youtubeExternalUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function youtubeMusicExternalUrl(videoId: string): string {
  return `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function youtubeEmbedUrl(
  videoId: string,
  opts: { madeForKids?: boolean } = {}
): string {
  const host = opts.madeForKids ? 'www.youtube-nocookie.com' : 'www.youtube.com';
  return `https://${host}/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1`;
}

export function videoDurationLabel(video: YouTubeVideoItem): string | undefined {
  if (video.liveBroadcastContent === 'live') return 'LIVE';
  if (video.durationLabel) return video.durationLabel;
  if (video.durationSeconds !== undefined) return formatDuration(video.durationSeconds);
  return undefined;
}

export function formatViewCount(viewCount: number | undefined, locale: string): string | undefined {
  if (viewCount === undefined || !Number.isFinite(viewCount)) return undefined;
  return new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(viewCount);
}

export function formatUploadDate(publishedAt: string | undefined, locale: string): string | undefined {
  if (!publishedAt) return undefined;
  const timestamp = Date.parse(publishedAt);
  if (!Number.isFinite(timestamp)) return undefined;
  const diffDays = Math.floor((Date.now() - timestamp) / 86_400_000);
  if (diffDays >= 0 && diffDays < 30) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-diffDays, 'day');
  }
  return new Date(timestamp).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
