import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectHttpProvider } from '@/modules/downloader/providers/directHttpProvider';
import { RssPodcastProvider } from '@/modules/downloader/providers/rssPodcastProvider';

describe('Downloader Providers Inspection & Matching', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects HTTP 403 and 404 responses in DirectHttpProvider instead of marking allowed', async () => {
    const provider = new DirectHttpProvider();
    const controller = new AbortController();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 403 }))
    );
    const forbidden = await provider.inspect(
      new URL('https://cdn.example.org/private/audio.mp3'),
      controller.signal
    );
    expect(forbidden.capabilities.canDownload).toBe(false);
    expect(forbidden.policy.code).toBe('AUTH_REQUIRED_NOT_SUPPORTED');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 }))
    );
    const missing = await provider.inspect(
      new URL('https://cdn.example.org/missing/video.mp4'),
      controller.signal
    );
    expect(missing.capabilities.canDownload).toBe(false);
    expect(missing.policy.code).toBe('FORMAT_UNSUPPORTED');
  });

  it('falls back to Range GET when HEAD returns 405 Method Not Allowed', async () => {
    const provider = new DirectHttpProvider();
    const controller = new AbortController();

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2]), {
          status: 206,
          headers: {
            'content-type': 'audio/mpeg',
            'content-range': 'bytes 0-1/5242880',
          },
        })
      );
    vi.stubGlobal('fetch', mockFetch);

    const res = await provider.inspect(
      new URL('https://cdn.example.org/episode.mp3'),
      controller.signal
    );
    expect(res.capabilities.canDownload).toBe(true);
    expect(res.capabilities.canResume).toBe(true);
    expect(res.formats[0]?.fileSizeBytes).toBe(5242880);
  });

  it('matches RSS and Atom feed URLs in RssPodcastProvider', () => {
    const rss = new RssPodcastProvider();
    expect(rss.match(new URL('https://example.org/feed.xml'))).toBe(true);
    expect(rss.match(new URL('https://example.org/shows/feed.atom'))).toBe(true);
    expect(rss.match(new URL('https://example.org/podcast/episodes?format=atom'))).toBe(true);
    expect(rss.match(new URL('https://example.org/video.mp4'))).toBe(false);
  });
});
