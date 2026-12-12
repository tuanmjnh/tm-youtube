import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isBundledShellHost,
  normalizeApiBaseUrl,
  resolveApiRuntime,
} from '@/modules/platform/api/runtimeConfig';
import { PlatformApiError, resolveApiUrl } from '@/modules/platform/api/apiClient';
import {
  fetchYouTubeCategories,
  fetchYouTubeHomeFeed,
  fetchYouTubeSearch,
  fetchYouTubeSuggest,
  fetchYouTubeVideo,
  isYouTubeLiveApiAvailable,
} from '@/modules/platform/api/youtubeApiClient';

const BUNDLED = { hostname: 'appassets.androidplatform.net', configuredBaseUrl: null };
const WEB = { hostname: 'tm-youtube.example', configuredBaseUrl: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('normalizeApiBaseUrl', () => {
  it('keeps an HTTPS origin and drops a trailing slash', () => {
    expect(normalizeApiBaseUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(normalizeApiBaseUrl(' https://api.example.com/v1/ ')).toBe('https://api.example.com/v1');
  });

  it('rejects empty, relative, non-http and plain-http remote origins', () => {
    expect(normalizeApiBaseUrl('')).toBeNull();
    expect(normalizeApiBaseUrl('   ')).toBeNull();
    expect(normalizeApiBaseUrl('/api')).toBeNull();
    expect(normalizeApiBaseUrl('ftp://api.example.com')).toBeNull();
    expect(normalizeApiBaseUrl('http://api.example.com')).toBeNull();
  });

  it('allows a loopback development server over http', () => {
    expect(normalizeApiBaseUrl('http://localhost:8787')).toBe('http://localhost:8787');
  });
});

describe('resolveApiRuntime', () => {
  it('uses the same origin in a browser/PWA deployment', () => {
    expect(resolveApiRuntime(WEB)).toEqual({ kind: 'same-origin', baseUrl: null });
  });

  it('reports unconfigured inside the bundled APK shell', () => {
    expect(isBundledShellHost('appassets.androidplatform.net')).toBe(true);
    expect(resolveApiRuntime(BUNDLED)).toEqual({ kind: 'unconfigured', baseUrl: null });
  });

  it('uses the configured origin inside the bundled APK shell', () => {
    expect(
      resolveApiRuntime({ ...BUNDLED, configuredBaseUrl: 'https://api.example.com/' })
    ).toEqual({ kind: 'configured', baseUrl: 'https://api.example.com' });
  });

  it('ignores an invalid configured origin', () => {
    expect(resolveApiRuntime({ ...BUNDLED, configuredBaseUrl: 'http://api.example.com' })).toEqual({
      kind: 'unconfigured',
      baseUrl: null,
    });
  });
});

describe('resolveApiUrl', () => {
  it('keeps relative paths on the web target', () => {
    expect(resolveApiUrl('/api/youtube/home', resolveApiRuntime(WEB))).toBe('/api/youtube/home');
  });

  it('prefixes the configured origin', () => {
    expect(
      resolveApiUrl(
        '/api/youtube/home',
        resolveApiRuntime({ ...BUNDLED, configuredBaseUrl: 'https://api.example.com' })
      )
    ).toBe('https://api.example.com/api/youtube/home');
  });

  it('returns null when no API origin exists', () => {
    expect(resolveApiUrl('/api/youtube/home', resolveApiRuntime(BUNDLED))).toBeNull();
  });
});

describe('YouTube API adapter', () => {
  const unconfigured = resolveApiRuntime(BUNDLED);
  const configured = resolveApiRuntime({ ...BUNDLED, configuredBaseUrl: 'https://api.example.com' });

  it('never calls the network inside an unconfigured APK shell', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(isYouTubeLiveApiAvailable(unconfigured)).toBe(false);
    const categories = await fetchYouTubeCategories({ regionCode: 'VN' }, { runtime: unconfigured });
    const home = await fetchYouTubeHomeFeed(
      { regionCode: 'VN', maxResults: 20 },
      { runtime: unconfigured }
    );
    const search = await fetchYouTubeSearch(
      { regionCode: 'VN', maxResults: 20, q: 'jazz' },
      { runtime: unconfigured }
    );
    const video = await fetchYouTubeVideo('dQw4w9WgXcQ', { runtime: unconfigured });
    const suggest = await fetchYouTubeSuggest(
      { q: 'ja', regionCode: 'VN' },
      { runtime: unconfigured }
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(categories.items).toEqual([]);
    expect(home).toMatchObject({ items: [], source: 'curated-official' });
    expect(search).toMatchObject({ items: [], source: 'curated-official' });
    expect(video).toEqual({ item: null, source: 'curated-official' });
    expect(suggest).toEqual({ videos: [], source: 'curated-official' });
  });

  it('requests the same-origin route on the web target', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchYouTubeHomeFeed(
      { regionCode: 'VN', maxResults: 20, videoCategoryId: '10', pageToken: 'CAoQAA' },
      { runtime: resolveApiRuntime(WEB) }
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url] = fetchSpy.mock.calls[0] as unknown as [string];
    expect(url).toBe(
      '/api/youtube/home?regionCode=VN&maxResults=20&videoCategoryId=10&pageToken=CAoQAA'
    );
  });

  it('requests the configured origin and encodes the query', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchYouTubeSearch(
      { regionCode: 'VN', maxResults: 20, q: 'lofi jazz' },
      { runtime: configured }
    );

    const [url] = fetchSpy.mock.calls[0] as unknown as [string];
    expect(url).toBe(
      'https://api.example.com/api/youtube/search?regionCode=VN&maxResults=20&q=lofi%20jazz'
    );
  });

  it('reports HTTP failures with a typed error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));

    await expect(
      fetchYouTubeVideo('dQw4w9WgXcQ', { runtime: configured })
    ).rejects.toBeInstanceOf(PlatformApiError);
  });
});
