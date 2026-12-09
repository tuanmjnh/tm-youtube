export type YouTubeApiErrorCode =
  | 'YOUTUBE_API_KEY_MISSING'
  | 'YOUTUBE_QUOTA_EXCEEDED'
  | 'YOUTUBE_API_UNAVAILABLE'
  | 'YOUTUBE_VIDEO_UNAVAILABLE';

export type YouTubeLiveBroadcastContent = 'live' | 'upcoming' | 'none';

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  description?: string;
  channelId: string;
  channelTitle: string;
  channelThumbnailUrl?: string;
  thumbnailUrl: string;
  /** ISO 8601. Curated seeds may omit it. */
  publishedAt?: string;
  /** Pre-formatted label for curated seeds (e.g. "LIVE"). */
  durationLabel?: string;
  durationSeconds?: number;
  viewCount?: number;
  categoryId?: string;
  liveBroadcastContent?: YouTubeLiveBroadcastContent;
  embeddable?: boolean;
  /** YouTube marks child-directed content; embed it privately and keep it out of local history. */
  madeForKids?: boolean;
  /** 0 for curated seeds; used for the 30-day metadata refresh policy. */
  metadataFetchedAt: number;
}

export interface YouTubeSearchResponse {
  items: YouTubeVideoItem[];
  nextPageToken?: string;
  prevPageToken?: string;
  source: 'youtube-api' | 'curated-official';
  notice?: string;
  errorCode?: YouTubeApiErrorCode;
  query?: string;
  regionCode?: string;
}

export interface YouTubeCategory {
  id: string;
  title: string;
}

export interface YouTubeCategoriesResponse {
  items: YouTubeCategory[];
  source: 'youtube-api' | 'curated-official';
  notice?: string;
}

export interface YouTubeSuggestResponse {
  videos: YouTubeVideoItem[];
  source: 'youtube-api' | 'curated-official';
  notice?: string;
}

export interface YouTubeVideoResponse {
  item: YouTubeVideoItem | null;
  source: 'youtube-api' | 'curated-official';
  errorCode?: YouTubeApiErrorCode;
  notice?: string;
}
