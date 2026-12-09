import { describe, expect, it } from 'vitest';
import {
  mapVideoResource,
  mergeVideoDetails,
  parseIsoDuration,
} from '@/modules/youtube/services/youtubeApi';
import {
  parseSearchParamsWithSchema,
  youtubeSearchParamsSchema,
  youtubeVideoIdSchema,
} from '@/modules/youtube/domain/schemas';
import { OFFICIAL_CURATED_YOUTUBE_VIDEOS, searchCuratedVideos } from '@/modules/youtube/services/youtubeCatalog';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';

function video(videoId: string, title = videoId): YouTubeVideoItem {
  return {
    videoId,
    title,
    channelId: 'channel',
    channelTitle: 'Channel',
    thumbnailUrl: '',
    metadataFetchedAt: 0,
  };
}

describe('YouTube API duration parsing', () => {
  it('parses documented ISO 8601 durations', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723);
    expect(parseIsoDuration('PT4M')).toBe(240);
    expect(parseIsoDuration('PT45S')).toBe(45);
    expect(parseIsoDuration('P1DT2H')).toBe(93600);
  });

  it('rejects malformed durations instead of guessing', () => {
    expect(parseIsoDuration(undefined)).toBeUndefined();
    expect(parseIsoDuration('')).toBeUndefined();
    expect(parseIsoDuration('4 minutes')).toBeUndefined();
    expect(parseIsoDuration('PT')).toBeUndefined();
  });
});

describe('YouTube hydration merge', () => {
  it('keeps search result order and applies details by video ID', () => {
    const search = [video('b'), video('a'), video('c')];
    const details = [
      { ...video('a', 'A detail'), viewCount: 10 },
      { ...video('c', 'C detail'), durationSeconds: 60 },
    ];
    const merged = mergeVideoDetails(search, details);
    expect(merged.map((item) => item.videoId)).toEqual(['b', 'a', 'c']);
    expect(merged[1].title).toBe('A detail');
    expect(merged[2].durationSeconds).toBe(60);
  });

  it('returns search results untouched when hydration found nothing', () => {
    const search = [video('a'), video('b')];
    expect(mergeVideoDetails(search, [])).toEqual(search);
  });
});

describe('YouTube video resource mapping', () => {
  it('carries the made-for-kids status only when YouTube reports it', () => {
    const base = { id: 'abc', snippet: { title: 'T', channelId: 'c', channelTitle: 'C' } };
    expect(mapVideoResource({ ...base, status: { madeForKids: true } })?.madeForKids).toBe(true);
    expect(mapVideoResource({ ...base, status: { madeForKids: false } })?.madeForKids).toBe(false);
    expect(mapVideoResource(base)?.madeForKids).toBeUndefined();
  });
});

describe('YouTube query validation', () => {
  it('rejects invalid search input without calling the API', () => {
    expect(
      parseSearchParamsWithSchema(new URLSearchParams({ q: '' }), youtubeSearchParamsSchema).success
    ).toBe(false);
    expect(
      parseSearchParamsWithSchema(
        new URLSearchParams({ q: 'x'.repeat(151) }),
        youtubeSearchParamsSchema
      ).success
    ).toBe(false);
    expect(
      parseSearchParamsWithSchema(
        new URLSearchParams({ q: 'lofi', maxResults: '999' }),
        youtubeSearchParamsSchema
      ).success
    ).toBe(false);
    expect(
      parseSearchParamsWithSchema(
        new URLSearchParams({ q: 'lofi', regionCode: 'VNM' }),
        youtubeSearchParamsSchema
      ).success
    ).toBe(false);
  });

  it('defaults region and order and normalizes allowed values', () => {
    const parsed = parseSearchParamsWithSchema(
      new URLSearchParams({ q: '  lofi  ', maxResults: '5', regionCode: 'vn' }),
      youtubeSearchParamsSchema
    );
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.q).toBe('lofi');
    expect(parsed.data.regionCode).toBe('VN');
    expect(parsed.data.order).toBe('relevance');
    expect(parsed.data.maxResults).toBe(5);
  });

  it('accepts only safe video ID shapes', () => {
    expect(youtubeVideoIdSchema.safeParse('jfKfPfyJRdk').success).toBe(true);
    expect(youtubeVideoIdSchema.safeParse('../etc/passwd').success).toBe(false);
    expect(youtubeVideoIdSchema.safeParse('').success).toBe(false);
  });
});

describe('Curated fallback', () => {
  it('keeps seeds unique, well-formed and with a usable thumbnail', () => {
    const ids = OFFICIAL_CURATED_YOUTUBE_VIDEOS.map((item) => item.videoId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of OFFICIAL_CURATED_YOUTUBE_VIDEOS) {
      expect(youtubeVideoIdSchema.safeParse(item.videoId).success, item.videoId).toBe(true);
      expect(item.channelId, item.videoId).toMatch(/^UC[\w-]{22}$/);
      expect(item.thumbnailUrl, item.videoId).toBe(
        `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`
      );
    }
  });

  it('filters by title or channel and always labels the source', () => {
    expect(searchCuratedVideos('lofi').length).toBeGreaterThan(0);
    expect(searchCuratedVideos('no-such-curated-title')).toEqual([]);
    expect(searchCuratedVideos('').length).toBeGreaterThan(0);
  });

  it('returns a labeled curated fallback when the API key is missing', async () => {
    const previous = process.env.YOUTUBE_API_KEY;
    delete process.env.YOUTUBE_API_KEY;
    try {
      const { searchYouTubeVideos } = await import('@/modules/youtube/services/youtubeApi');
      const result = await searchYouTubeVideos({ q: 'lofi', regionCode: 'VN', order: 'relevance' });
      expect(result.source).toBe('curated-official');
      expect(result.errorCode).toBe('YOUTUBE_API_KEY_MISSING');
      expect(result.items.length).toBeGreaterThan(0);
      expect(result.notice).toContain('curated official YouTube embeds');
    } finally {
      if (previous === undefined) delete process.env.YOUTUBE_API_KEY;
      else process.env.YOUTUBE_API_KEY = previous;
    }
  });
});
