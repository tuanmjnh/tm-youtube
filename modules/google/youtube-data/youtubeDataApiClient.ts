import type { GoogleErrorCode } from '@/modules/google/auth/googleConnection.types';
import {
  ytChannelsListResponseSchema,
  ytPlaylistItemsListResponseSchema,
  ytPlaylistsListResponseSchema,
  ytSubscriptionsListResponseSchema,
  ytVideosListResponseSchema,
  type YTChannelApiItem,
  type YTPlaylistApiItem,
  type YTPlaylistItemApiItem,
  type YTSubscriptionApiItem,
  type YTVideoApiItem,
  type YouTubePaginatedPage,
} from '@/modules/google/youtube-data/youtubeData.types';
import type { z } from 'zod';

const YOUTUBE_API_BASE = 'https://youtube.googleapis.com/youtube/v3';
const MAX_CONCURRENT_REQUESTS = 2;

export class YouTubeDataApiError extends Error {
  readonly code: GoogleErrorCode;
  readonly httpStatus?: number;
  readonly retryable: boolean;

  constructor(
    code: GoogleErrorCode,
    message: string,
    opts?: { httpStatus?: number; retryable?: boolean }
  ) {
    super(message);
    this.name = 'YouTubeDataApiError';
    this.code = code;
    this.httpStatus = opts?.httpStatus;
    this.retryable = Boolean(opts?.retryable);
  }
}

let activeCount = 0;
const waitQueue: Array<() => void> = [];

async function withConcurrencyLimit<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException('Request aborted', 'AbortError');
  }
  if (activeCount >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = waitQueue.indexOf(wake);
        if (idx >= 0) waitQueue.splice(idx, 1);
        reject(new DOMException('Request aborted', 'AbortError'));
      };
      const wake = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      waitQueue.push(wake);
    });
  }
  activeCount += 1;
  try {
    return await fn();
  } finally {
    activeCount = Math.max(0, activeCount - 1);
    const next = waitQueue.shift();
    if (next) next();
  }
}

const inflightGets = new Map<string, Promise<unknown>>();

function classifyHttpError(status: number, bodyText: string): YouTubeDataApiError {
  const lower = bodyText.toLowerCase();
  if (status === 401) {
    return new YouTubeDataApiError('unauthorized', 'YouTube access token expired or invalid.', {
      httpStatus: 401,
      retryable: false,
    });
  }
  if (status === 403) {
    if (lower.includes('quotaexceeded') || lower.includes('dailylimitexceeded')) {
      return new YouTubeDataApiError(
        'quota-exceeded',
        'YouTube Data API daily quota exceeded. Showing cached local data.',
        { httpStatus: 403, retryable: false }
      );
    }
    return new YouTubeDataApiError(
      'insufficient-permission',
      'Missing YouTube read-only permission for this resource.',
      { httpStatus: 403, retryable: false }
    );
  }
  if (status === 404) {
    return new YouTubeDataApiError('not-found', 'Requested YouTube resource is unavailable.', {
      httpStatus: 404,
      retryable: false,
    });
  }
  if (status === 429) {
    return new YouTubeDataApiError('rate-limited', 'YouTube Data API rate limit reached.', {
      httpStatus: 429,
      retryable: true,
    });
  }
  if (status >= 500) {
    return new YouTubeDataApiError('network-error', `YouTube service temporary error (${status}).`, {
      httpStatus: status,
      retryable: true,
    });
  }
  return new YouTubeDataApiError('unknown', `YouTube request failed (${status}).`, {
    httpStatus: status,
    retryable: false,
  });
}

async function sleepWithJitter(attempt: number, signal?: AbortSignal): Promise<void> {
  const baseMs = Math.min(4000, 450 * 2 ** attempt);
  const jitter = Math.floor(Math.random() * 250);
  const total = baseMs + jitter;
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, total);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const ALLOWED_GET_ENDPOINTS = new Set([
  'channels',
  'subscriptions',
  'playlists',
  'playlistItems',
  'videos',
]);

async function executeReadOnlyGet<T>(
  endpoint: 'channels' | 'subscriptions' | 'playlists' | 'playlistItems' | 'videos',
  params: Record<string, string | number | undefined>,
  schema: z.ZodType<T>,
  accessToken: string,
  opts?: { signal?: AbortSignal; accountSub?: string }
): Promise<T> {
  if (!ALLOWED_GET_ENDPOINTS.has(endpoint)) {
    throw new YouTubeDataApiError('unknown', `Disallowed endpoint: ${endpoint}`);
  }
  if (!accessToken.trim()) {
    throw new YouTubeDataApiError('unauthorized', 'Missing in-memory YouTube access token.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new YouTubeDataApiError('offline', 'Device is offline.');
  }

  const url = new URL(`${YOUTUBE_API_BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
  const publicApiKey = process.env.NEXT_PUBLIC_YOUTUBE_API_KEY?.trim();
  if (publicApiKey) {
    url.searchParams.set('key', publicApiKey);
  }

  // Never include raw accessToken in map keys or error strings
  const dedupKey = `${opts?.accountSub ?? 'anon'}:${url.pathname}?${url.searchParams.toString()}`;
  const existing = inflightGets.get(dedupKey);
  if (existing) {
    return existing as Promise<T>;
  }

  const run = withConcurrencyLimit(async () => {
    const maxRetries = 2;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (opts?.signal?.aborted) {
        throw new DOMException('Request aborted', 'AbortError');
      }

      try {
        const res = await fetch(url.toString(), {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
          cache: 'no-store',
          signal: opts?.signal,
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const apiErr = classifyHttpError(res.status, text);
          if (apiErr.retryable && attempt < maxRetries) {
            lastError = apiErr;
            await sleepWithJitter(attempt, opts?.signal);
            continue;
          }
          throw apiErr;
        }

        const json: unknown = await res.json();
        return schema.parse(json);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          throw err;
        }
        if (err instanceof YouTubeDataApiError) {
          if (err.retryable && attempt < maxRetries) {
            lastError = err;
            await sleepWithJitter(attempt, opts?.signal);
            continue;
          }
          throw err;
        }
        const wrapped = new YouTubeDataApiError(
          'network-error',
          err instanceof Error ? err.message : 'Network error calling YouTube Data API',
          { retryable: true }
        );
        if (attempt < maxRetries) {
          lastError = wrapped;
          await sleepWithJitter(attempt, opts?.signal);
          continue;
        }
        throw wrapped;
      }
    }

    throw lastError ?? new YouTubeDataApiError('unknown', 'YouTube API request failed.');
  }, opts?.signal);

  inflightGets.set(dedupKey, run);
  try {
    return await run;
  } finally {
    inflightGets.delete(dedupKey);
  }
}

export interface RequestContext {
  accessToken: string;
  accountSub?: string;
  signal?: AbortSignal;
}

export const youtubeReadOnlyApiClient = {
  async getMyChannel(ctx: RequestContext): Promise<YTChannelApiItem | null> {
    const data = await executeReadOnlyGet(
      'channels',
      {
        part: 'snippet,contentDetails,statistics',
        mine: 'true',
      },
      ytChannelsListResponseSchema,
      ctx.accessToken,
      { signal: ctx.signal, accountSub: ctx.accountSub }
    );
    return data.items?.[0] ?? null;
  },

  async listMySubscriptions(
    ctx: RequestContext,
    opts?: { pageToken?: string; maxResults?: number }
  ): Promise<YouTubePaginatedPage<YTSubscriptionApiItem>> {
    const data = await executeReadOnlyGet(
      'subscriptions',
      {
        part: 'snippet,contentDetails',
        mine: 'true',
        maxResults: Math.min(50, Math.max(1, opts?.maxResults ?? 25)),
        pageToken: opts?.pageToken,
      },
      ytSubscriptionsListResponseSchema,
      ctx.accessToken,
      { signal: ctx.signal, accountSub: ctx.accountSub }
    );
    return {
      items: data.items ?? [],
      nextPageToken: data.nextPageToken,
      totalResults: data.pageInfo?.totalResults,
    };
  },

  async listMyPlaylists(
    ctx: RequestContext,
    opts?: { pageToken?: string; maxResults?: number }
  ): Promise<YouTubePaginatedPage<YTPlaylistApiItem>> {
    const data = await executeReadOnlyGet(
      'playlists',
      {
        part: 'snippet,contentDetails,status',
        mine: 'true',
        maxResults: Math.min(50, Math.max(1, opts?.maxResults ?? 25)),
        pageToken: opts?.pageToken,
      },
      ytPlaylistsListResponseSchema,
      ctx.accessToken,
      { signal: ctx.signal, accountSub: ctx.accountSub }
    );
    return {
      items: data.items ?? [],
      nextPageToken: data.nextPageToken,
      totalResults: data.pageInfo?.totalResults,
    };
  },

  async listPlaylistItems(
    ctx: RequestContext,
    opts: { playlistId: string; pageToken?: string; maxResults?: number }
  ): Promise<YouTubePaginatedPage<YTPlaylistItemApiItem>> {
    const data = await executeReadOnlyGet(
      'playlistItems',
      {
        part: 'snippet,contentDetails',
        playlistId: opts.playlistId,
        maxResults: Math.min(50, Math.max(1, opts.maxResults ?? 25)),
        pageToken: opts.pageToken,
      },
      ytPlaylistItemsListResponseSchema,
      ctx.accessToken,
      { signal: ctx.signal, accountSub: ctx.accountSub }
    );
    return {
      items: data.items ?? [],
      nextPageToken: data.nextPageToken,
      totalResults: data.pageInfo?.totalResults,
    };
  },

  async getVideosByIds(
    ctx: RequestContext,
    videoIds: string[]
  ): Promise<YTVideoApiItem[]> {
    const unique = Array.from(new Set(videoIds.map((id) => id.trim()).filter(Boolean)));
    if (unique.length === 0) return [];

    const batches: YTVideoApiItem[] = [];
    for (let i = 0; i < unique.length; i += 50) {
      const chunk = unique.slice(i, i + 50);
      const data = await executeReadOnlyGet(
        'videos',
        {
          part: 'snippet,contentDetails',
          id: chunk.join(','),
        },
        ytVideosListResponseSchema,
        ctx.accessToken,
        { signal: ctx.signal, accountSub: ctx.accountSub }
      );
      if (data.items) {
        batches.push(...data.items);
      }
    }
    return batches;
  },
};
