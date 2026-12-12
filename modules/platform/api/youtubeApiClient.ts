import type {
  YouTubeCategoriesResponse,
  YouTubeSearchResponse,
  YouTubeSuggestResponse,
  YouTubeVideoResponse,
} from '@/modules/youtube/domain/types';
import { apiGetJson } from './apiClient';
import { getApiRuntime, type ApiRuntimeConfig } from './runtimeConfig';

export interface YouTubeFeedParams {
  regionCode: string;
  maxResults: number;
  pageToken?: string;
  videoCategoryId?: string;
}

export interface YouTubeSearchParams extends YouTubeFeedParams {
  q: string;
}

export interface YouTubeSuggestParams {
  q: string;
  regionCode: string;
}

/**
 * True when this runtime can reach a YouTube metadata provider.
 * The bundled APK without a configured API origin is "unconfigured": callers get
 * curated/local data instead of a request that cannot succeed.
 */
export function isYouTubeLiveApiAvailable(runtime: ApiRuntimeConfig = getApiRuntime()): boolean {
  return runtime.kind !== 'unconfigured';
}

const UNCONFIGURED = { source: 'curated-official' } as const;

function feedQuery(params: YouTubeFeedParams): string {
  const search = new URLSearchParams({
    regionCode: params.regionCode,
    maxResults: String(params.maxResults),
  });
  if (params.videoCategoryId) search.set('videoCategoryId', params.videoCategoryId);
  if (params.pageToken) search.set('pageToken', params.pageToken);
  return search.toString();
}

export async function fetchYouTubeCategories(
  params: { regionCode: string },
  options: { signal?: AbortSignal; runtime?: ApiRuntimeConfig } = {}
): Promise<YouTubeCategoriesResponse> {
  if (!isYouTubeLiveApiAvailable(options.runtime)) {
    return { items: [], ...UNCONFIGURED };
  }
  return apiGetJson<YouTubeCategoriesResponse>(
    `/api/youtube/categories?regionCode=${encodeURIComponent(params.regionCode)}`,
    options
  );
}

export async function fetchYouTubeHomeFeed(
  params: YouTubeFeedParams,
  options: { signal?: AbortSignal; runtime?: ApiRuntimeConfig } = {}
): Promise<YouTubeSearchResponse> {
  if (!isYouTubeLiveApiAvailable(options.runtime)) {
    return { items: [], ...UNCONFIGURED, errorCode: 'YOUTUBE_API_KEY_MISSING' };
  }
  return apiGetJson<YouTubeSearchResponse>(`/api/youtube/home?${feedQuery(params)}`, options);
}

export async function fetchYouTubeSearch(
  params: YouTubeSearchParams,
  options: { signal?: AbortSignal; runtime?: ApiRuntimeConfig } = {}
): Promise<YouTubeSearchResponse> {
  if (!isYouTubeLiveApiAvailable(options.runtime)) {
    return {
      items: [],
      ...UNCONFIGURED,
      errorCode: 'YOUTUBE_API_KEY_MISSING',
      query: params.q,
      regionCode: params.regionCode,
    };
  }
  const query = `${feedQuery(params)}&q=${encodeURIComponent(params.q)}`;
  return apiGetJson<YouTubeSearchResponse>(`/api/youtube/search?${query}`, options);
}

export async function fetchYouTubeVideo(
  videoId: string,
  options: { signal?: AbortSignal; runtime?: ApiRuntimeConfig } = {}
): Promise<YouTubeVideoResponse> {
  if (!isYouTubeLiveApiAvailable(options.runtime)) {
    // The theater falls back to curated metadata; the official embed still plays.
    return { item: null, ...UNCONFIGURED };
  }
  return apiGetJson<YouTubeVideoResponse>(
    `/api/youtube/video/${encodeURIComponent(videoId)}`,
    options
  );
}

export async function fetchYouTubeSuggest(
  params: YouTubeSuggestParams,
  options: { signal?: AbortSignal; runtime?: ApiRuntimeConfig } = {}
): Promise<YouTubeSuggestResponse> {
  if (!isYouTubeLiveApiAvailable(options.runtime)) {
    // Autocomplete keeps its local query/recent suggestions.
    return { videos: [], ...UNCONFIGURED };
  }
  const query = new URLSearchParams({ q: params.q, regionCode: params.regionCode });
  return apiGetJson<YouTubeSuggestResponse>(`/api/youtube/suggest?${query.toString()}`, options);
}
