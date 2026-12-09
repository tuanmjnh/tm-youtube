import type {
  YouTubeApiErrorCode,
  YouTubeCategoriesResponse,
  YouTubeCategory,
  YouTubeSearchResponse,
  YouTubeVideoItem,
} from '../domain/types';
import type { YouTubeHomeParams, YouTubeSearchParams } from '../domain/schemas';
import {
  OFFICIAL_CURATED_YOUTUBE_VIDEOS,
  searchCuratedVideos,
} from './youtubeCatalog';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const SEARCH_REVALIDATE_SECONDS = 300;
const HOME_REVALIDATE_SECONDS = 600;
const VIDEO_REVALIDATE_SECONDS = 600;
const CATEGORIES_REVALIDATE_SECONDS = 3600;

export class YouTubeApiError extends Error {
  constructor(
    public readonly code: YouTubeApiErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'YouTubeApiError';
  }
}

interface YouTubeThumbnails {
  default?: { url?: string };
  medium?: { url?: string };
  high?: { url?: string };
}

interface YouTubeSnippet {
  title?: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  publishedAt?: string;
  categoryId?: string;
  liveBroadcastContent?: 'live' | 'upcoming' | 'none';
  thumbnails?: YouTubeThumbnails;
}

interface YouTubeVideoResource {
  id?: string;
  snippet?: YouTubeSnippet;
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string };
  status?: { embeddable?: boolean; madeForKids?: boolean };
}

interface YouTubeListResponse<T> {
  items?: T[];
  nextPageToken?: string;
  prevPageToken?: string;
}

interface YouTubeErrorPayload {
  error?: { errors?: Array<{ reason?: string }>; message?: string };
}

export function parseIsoDuration(value?: string): number | undefined {
  if (!value) return undefined;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value);
  if (!match) return undefined;
  const [, days, hours, minutes, seconds] = match;
  if (!days && !hours && !minutes && !seconds) return undefined;
  return (
    Number(days ?? 0) * 86400 +
    Number(hours ?? 0) * 3600 +
    Number(minutes ?? 0) * 60 +
    Math.floor(Number(seconds ?? 0))
  );
}

function pickThumbnail(thumbnails?: YouTubeThumbnails, videoId?: string): string {
  return (
    thumbnails?.high?.url ||
    thumbnails?.medium?.url ||
    thumbnails?.default?.url ||
    (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '')
  );
}

export function mapVideoResource(resource: YouTubeVideoResource): YouTubeVideoItem | null {
  const videoId = resource.id;
  if (!videoId) return null;
  return {
    videoId,
    title: resource.snippet?.title ?? 'YouTube Video',
    description: resource.snippet?.description,
    channelId: resource.snippet?.channelId ?? '',
    channelTitle: resource.snippet?.channelTitle ?? 'YouTube Channel',
    thumbnailUrl: pickThumbnail(resource.snippet?.thumbnails, videoId),
    publishedAt: resource.snippet?.publishedAt,
    durationSeconds: parseIsoDuration(resource.contentDetails?.duration),
    viewCount: Number.isFinite(Number(resource.statistics?.viewCount))
      ? Number(resource.statistics?.viewCount)
      : undefined,
    categoryId: resource.snippet?.categoryId,
    liveBroadcastContent: resource.snippet?.liveBroadcastContent,
    embeddable: resource.status?.embeddable,
    madeForKids: resource.status?.madeForKids,
    metadataFetchedAt: Date.now(),
  };
}

/** Merge `videos.list` details into search results, preserving search order. */
export function mergeVideoDetails(
  items: YouTubeVideoItem[],
  details: YouTubeVideoItem[]
): YouTubeVideoItem[] {
  if (details.length === 0) return items;
  const byId = new Map(details.map((detail) => [detail.videoId, detail]));
  return items.map((item) => {
    const detail = byId.get(item.videoId);
    return detail ? { ...item, ...detail, title: detail.title || item.title } : item;
  });
}

/** Static fallback: category IDs YouTube documents publicly, so chips work without an API key. */
const DEFAULT_CATEGORIES: YouTubeCategory[] = [
  { id: '10', title: 'Music' },
  { id: '20', title: 'Gaming' },
  { id: '24', title: 'Entertainment' },
  { id: '25', title: 'News & Politics' },
  { id: '17', title: 'Sports' },
  { id: '28', title: 'Science & Technology' },
  { id: '27', title: 'Education' },
  { id: '23', title: 'Comedy' },
  { id: '26', title: 'Howto & Style' },
  { id: '22', title: 'People & Blogs' },
];

function getApiKey(): string | undefined {
  return process.env.YOUTUBE_API_KEY?.trim() || undefined;
}

/** True when the server can call the YouTube Data API. UI uses it to explain curated fallback. */
export function hasYouTubeApiKey(): boolean {
  return Boolean(getApiKey());
}

async function fetchYouTube<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  revalidateSeconds: number
): Promise<T> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new YouTubeApiError(
      'YOUTUBE_API_KEY_MISSING',
      'YOUTUBE_API_KEY is not configured on the server.'
    );
  }

  const url = new URL(`${YOUTUBE_API_BASE}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  url.searchParams.set('key', apiKey);

  let res: Response;
  try {
    res = await fetch(url.toString(), { next: { revalidate: revalidateSeconds } });
  } catch {
    throw new YouTubeApiError('YOUTUBE_API_UNAVAILABLE', 'Unable to reach YouTube Data API.');
  }

  if (!res.ok) {
    let reason = '';
    try {
      const payload = (await res.json()) as YouTubeErrorPayload;
      reason = payload.error?.errors?.[0]?.reason ?? '';
    } catch {
      // Body was not JSON; fall through to the status-based error below.
    }
    if (res.status === 404) {
      throw new YouTubeApiError('YOUTUBE_VIDEO_UNAVAILABLE', 'YouTube video is unavailable.');
    }
    if (res.status === 403 && reason === 'quotaExceeded') {
      throw new YouTubeApiError('YOUTUBE_QUOTA_EXCEEDED', 'YouTube API quota exceeded.');
    }
    if (res.status === 429) {
      throw new YouTubeApiError('YOUTUBE_QUOTA_EXCEEDED', 'YouTube API rate limit reached.');
    }
    throw new YouTubeApiError(
      'YOUTUBE_API_UNAVAILABLE',
      `YouTube Data API returned HTTP ${res.status}.`
    );
  }

  return (await res.json()) as T;
}

async function hydrateVideoDetails(items: YouTubeVideoItem[]): Promise<YouTubeVideoItem[]> {
  if (items.length === 0) return items;
  const ids = Array.from(new Set(items.map((item) => item.videoId)));
  const details: YouTubeVideoItem[] = [];
  try {
    for (let index = 0; index < ids.length; index += 50) {
      const chunk = ids.slice(index, index + 50);
      const payload = await fetchYouTube<YouTubeListResponse<YouTubeVideoResource>>(
        'videos',
        {
          part: 'snippet,contentDetails,statistics,status',
          id: chunk.join(','),
          maxResults: chunk.length,
        },
        SEARCH_REVALIDATE_SECONDS
      );
      for (const resource of payload.items ?? []) {
        const mapped = mapVideoResource(resource);
        if (mapped) details.push(mapped);
      }
    }
  } catch (error) {
    // Hydration is best-effort: search snippets already have title/channel/thumbnail.
    if (!(error instanceof YouTubeApiError)) throw error;
    return items;
  }
  return mergeVideoDetails(items, details);
}

function curatedNotice(reason: string): string {
  return `${reason} Showing curated official YouTube embeds; paste any YouTube link or video ID to open it in the official IFrame player.`;
}

export async function searchYouTubeVideos(
  params: YouTubeSearchParams
): Promise<YouTubeSearchResponse> {
  const baseResult: Pick<YouTubeSearchResponse, 'source' | 'query' | 'regionCode'> = {
    source: 'youtube-api',
    query: params.q,
    regionCode: params.regionCode,
  };

  try {
    const payload = await fetchYouTube<
      YouTubeListResponse<{ id?: { videoId?: string }; snippet?: YouTubeSnippet }>
    >(
      'search',
      {
        part: 'snippet',
        type: 'video',
        q: params.q,
        regionCode: params.regionCode,
        relevanceLanguage: params.regionCode === 'VN' ? 'vi' : 'en',
        order: params.order,
        safeSearch: 'moderate',
        maxResults: params.maxResults ?? 20,
        pageToken: params.pageToken,
        videoCategoryId: params.videoCategoryId,
      },
      SEARCH_REVALIDATE_SECONDS
    );

    const items: YouTubeVideoItem[] = (payload.items ?? [])
      .filter((entry) => entry.id?.videoId)
      .map((entry) => {
        const videoId = entry.id!.videoId!;
        return {
          videoId,
          title: entry.snippet?.title ?? 'YouTube Video',
          description: entry.snippet?.description,
          channelId: entry.snippet?.channelId ?? '',
          channelTitle: entry.snippet?.channelTitle ?? 'YouTube Channel',
          thumbnailUrl: pickThumbnail(entry.snippet?.thumbnails, videoId),
          publishedAt: entry.snippet?.publishedAt,
          metadataFetchedAt: Date.now(),
        };
      });

    return {
      ...baseResult,
      items: await hydrateVideoDetails(items),
      nextPageToken: payload.nextPageToken,
      prevPageToken: payload.prevPageToken,
    };
  } catch (error) {
    if (!(error instanceof YouTubeApiError)) throw error;
    return {
      ...baseResult,
      items: searchCuratedVideos(params.q),
      source: 'curated-official',
      errorCode: error.code,
      notice: curatedNotice(error.message),
    };
  }
}

export async function getYouTubeHome(
  params: YouTubeHomeParams
): Promise<YouTubeSearchResponse> {
  const baseResult: Pick<YouTubeSearchResponse, 'source' | 'regionCode'> = {
    source: 'youtube-api',
    regionCode: params.regionCode,
  };

  try {
    const payload = await fetchYouTube<YouTubeListResponse<YouTubeVideoResource>>(
      'videos',
      {
        part: 'snippet,contentDetails,statistics,status',
        chart: 'mostPopular',
        regionCode: params.regionCode,
        maxResults: params.maxResults ?? 20,
        pageToken: params.pageToken,
        videoCategoryId: params.videoCategoryId,
      },
      HOME_REVALIDATE_SECONDS
    );

    return {
      ...baseResult,
      items: (payload.items ?? [])
        .map(mapVideoResource)
        .filter((item): item is YouTubeVideoItem => item !== null),
      nextPageToken: payload.nextPageToken,
      prevPageToken: payload.prevPageToken,
    };
  } catch (error) {
    if (!(error instanceof YouTubeApiError)) throw error;
    return {
      ...baseResult,
      items: OFFICIAL_CURATED_YOUTUBE_VIDEOS,
      source: 'curated-official',
      errorCode: error.code,
      notice: curatedNotice(error.message),
    };
  }
}

export async function getYouTubeVideo(videoId: string): Promise<YouTubeVideoItem | null> {
  try {
    const payload = await fetchYouTube<YouTubeListResponse<YouTubeVideoResource>>(
      'videos',
      { part: 'snippet,contentDetails,statistics,status', id: videoId },
      VIDEO_REVALIDATE_SECONDS
    );
    const resource = payload.items?.[0];
    return resource ? mapVideoResource(resource) : null;
  } catch (error) {
    if (!(error instanceof YouTubeApiError)) throw error;
    if (error.code === 'YOUTUBE_API_KEY_MISSING') return null;
    throw error;
  }
}

export async function getYouTubeCategories(
  regionCode: string
): Promise<YouTubeCategoriesResponse> {
  try {
    const payload = await fetchYouTube<
      YouTubeListResponse<{ id?: string; snippet?: { title?: string; assignable?: boolean } }>
    >(
      'videoCategories',
      { part: 'snippet', regionCode },
      CATEGORIES_REVALIDATE_SECONDS
    );
    const items: YouTubeCategory[] = (payload.items ?? [])
      .filter((item) => item.id && item.snippet?.title && item.snippet.assignable !== false)
      .map((item) => ({ id: item.id!, title: item.snippet!.title! }));
    return items.length > 0 ? { items, source: 'youtube-api' } : { items: DEFAULT_CATEGORIES, source: 'curated-official', notice: 'YouTube returned no categories for this region; using the documented defaults.' };
  } catch (error) {
    if (!(error instanceof YouTubeApiError)) throw error;
    return {
      items: DEFAULT_CATEGORIES,
      source: 'curated-official',
      notice: error.message,
    };
  }
}

export async function suggestYouTubeVideos(params: {
  q: string;
  regionCode: string;
}): Promise<YouTubeSearchResponse> {
  return searchYouTubeVideos({
    q: params.q,
    regionCode: params.regionCode,
    order: 'relevance',
    maxResults: 5,
  });
}
