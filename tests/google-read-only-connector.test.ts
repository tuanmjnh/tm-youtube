import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isEphemeralPreviewHost,
  resolveEffectiveAuthDomain,
} from '@/modules/google/auth/firebaseClient';
import {
  clearInMemoryYouTubeToken,
  getInMemoryYouTubeAccessToken,
  hasValidInMemoryYouTubeToken,
  mapApiErrorCodeToStatus,
  storeInMemoryYouTubeToken,
} from '@/modules/google/auth/googleConnectionController';
import {
  GOOGLE_CACHE_TTL_MS,
  isCacheStale,
  makeCacheMetaId,
} from '@/modules/google/storage/googleCachePolicy';
import {
  mapYouTubeChannel,
  mapYouTubePlaylist,
  mapYouTubePlaylistItem,
  mapYouTubeSubscription,
  parseIso8601DurationToLabel,
  sanitizeHttpsImageUrl,
} from '@/modules/google/youtube-data/youtubeMappers';
import {
  youtubeReadOnlyApiClient,
  YouTubeDataApiError,
} from '@/modules/google/youtube-data/youtubeDataApiClient';

describe('In-memory YouTube token lifecycle', () => {
  afterEach(() => {
    clearInMemoryYouTubeToken();
  });

  it('stores token in memory, scopes by account sub, and enforces expiry', () => {
    const token = storeInMemoryYouTubeToken('ya29.test-token', 'sub_user_1', undefined, 5_000);
    expect(hasValidInMemoryYouTubeToken('sub_user_1', token.acquiredAt + 1_000)).toBe(true);
    expect(hasValidInMemoryYouTubeToken('sub_user_2', token.acquiredAt + 1_000)).toBe(false);
    expect(getInMemoryYouTubeAccessToken('sub_user_1')).toBe('ya29.test-token');
    expect(getInMemoryYouTubeAccessToken('sub_user_2')).toBeNull();

    expect(hasValidInMemoryYouTubeToken('sub_user_1', token.expiresAt + 1)).toBe(false);
    clearInMemoryYouTubeToken();
    expect(getInMemoryYouTubeAccessToken('sub_user_1')).toBeNull();
  });

  it('maps API/offline error codes to typed 8-state connection status accurately', () => {
    expect(mapApiErrorCodeToStatus('offline', true)).toBe('offline-with-cache');
    expect(mapApiErrorCodeToStatus('offline', false)).toBe('error');
    expect(mapApiErrorCodeToStatus('unauthorized', true)).toBe('token-expired');
    expect(mapApiErrorCodeToStatus('insufficient-permission', true)).toBe('permission-denied');
    expect(mapApiErrorCodeToStatus('quota-exceeded', true)).toBe('error');
  });
});

describe('YouTube Data API v3 Read-Only Client', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('sends strictly GET requests with Bearer header and validates channel/subscriptions/playlists', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      expect(init?.method).toBe('GET');
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer ya29.secret');
      expect(url).not.toContain('ya29.secret');
      expect(url.startsWith('https://youtube.googleapis.com/youtube/v3/')).toBe(true);

      if (url.includes('/channels')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'UC_MY_CHANNEL',
                snippet: {
                  title: 'My Test Channel',
                  customUrl: '@testchannel',
                  thumbnails: { high: { url: 'https://yt3.ggpht.com/avatar.jpg' } },
                },
                contentDetails: { relatedPlaylists: { uploads: 'UU_MY_CHANNEL' } },
                statistics: { subscriberCount: '1200', videoCount: '45', viewCount: '9000' },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes('/subscriptions')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'SUB_1',
                snippet: {
                  title: 'Subscribed Creator',
                  resourceId: { channelId: 'UC_SUB_1' },
                  thumbnails: { medium: { url: 'https://yt3.ggpht.com/sub1.jpg' } },
                },
                contentDetails: { totalItemCount: 88, newItemCount: 2 },
              },
            ],
            nextPageToken: 'PAGE_2',
          }),
          { status: 200 }
        );
      }

      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const channel = await youtubeReadOnlyApiClient.getMyChannel({
      accessToken: 'ya29.secret',
      accountSub: 'sub_1',
    });
    expect(channel?.id).toBe('UC_MY_CHANNEL');
    expect(channel?.contentDetails?.relatedPlaylists?.uploads).toBe('UU_MY_CHANNEL');

    const subs = await youtubeReadOnlyApiClient.listMySubscriptions({
      accessToken: 'ya29.secret',
      accountSub: 'sub_1',
    });
    expect(subs.items).toHaveLength(1);
    expect(subs.nextPageToken).toBe('PAGE_2');
  });

  it('does not retry 401 unauthorized or 403 quotaExceeded errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), {
          status: 403,
        })
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      youtubeReadOnlyApiClient.getMyChannel({ accessToken: 'bad', accountSub: 'sub_1' })
    ).rejects.toMatchObject({ code: 'unauthorized' } satisfies Partial<YouTubeDataApiError>);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(
      youtubeReadOnlyApiClient.listMyPlaylists({ accessToken: 'ok', accountSub: 'sub_1' })
    ).rejects.toMatchObject({ code: 'quota-exceeded' } satisfies Partial<YouTubeDataApiError>);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('aborts in-flight requests cleanly when account switches', async () => {
    const controller = new AbortController();
    globalThis.fetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })
    ) as unknown as typeof fetch;

    const pending = youtubeReadOnlyApiClient.listMyPlaylists({
      accessToken: 'ya29.abc',
      accountSub: 'sub_1',
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toThrow(/Aborted/i);
  });
});

describe('Mappers, HTTPS sanitization, and TTL policy', () => {
  it('sanitizes remote thumbnail URLs to HTTPS only and maps entities scoped by sub', () => {
    expect(sanitizeHttpsImageUrl('https://i.ytimg.com/vi/abc/mqdefault.jpg')).toBe(
      'https://i.ytimg.com/vi/abc/mqdefault.jpg'
    );
    expect(sanitizeHttpsImageUrl('http://insecure.example.com/a.jpg')).toBeUndefined();
    expect(sanitizeHttpsImageUrl('javascript:alert(1)')).toBeUndefined();

    expect(parseIso8601DurationToLabel('PT1H04M09S')).toBe('1:04:09');
    expect(parseIso8601DurationToLabel('PT3M05S')).toBe('3:05');

    const ch = mapYouTubeChannel(
      {
        id: 'UC_1',
        snippet: {
          title: 'Channel One',
          thumbnails: { default: { url: 'http://bad.test/a.jpg' }, medium: { url: 'https://yt3.ggpht.com/ok.jpg' } },
        },
        statistics: { subscriberCount: '50' },
      },
      'sub_A',
      1000
    );
    expect(ch.id).toBe('sub_A:UC_1');
    expect(ch.googleAccountSub).toBe('sub_A');
    expect(ch.thumbnailUrl).toBe('https://yt3.ggpht.com/ok.jpg');

    const sub = mapYouTubeSubscription(
      {
        id: 'S_1',
        snippet: { title: 'Sub Title', resourceId: { channelId: 'UC_TARGET' } },
      },
      'sub_A',
      0,
      1000
    );
    expect(sub?.id).toBe('sub_A:S_1');
    expect(sub?.channelId).toBe('UC_TARGET');

    const pl = mapYouTubePlaylist(
      { id: 'PL_1', snippet: { title: 'Favorites' }, contentDetails: { itemCount: 12 } },
      'sub_A',
      0,
      1000
    );
    expect(pl.id).toBe('sub_A:PL_1');

    const item = mapYouTubePlaylistItem(
      {
        id: 'PLI_1',
        snippet: { title: 'Track', position: 0 },
        contentDetails: { videoId: 'VID_123' },
      },
      'sub_A',
      'PL_1',
      0,
      1000,
      new Map([['VID_123', '3:45']])
    );
    expect(item.id).toBe('sub_A:PL_1:PLI_1');
    expect(item.videoId).toBe('VID_123');
    expect(item.durationLabel).toBe('3:45');
  });

  it('evaluates TTL cache freshness accurately', () => {
    const metaId = makeCacheMetaId('sub_A', 'playlist-items', 'PL_1');
    expect(metaId).toBe('sub_A:playlist-items:PL_1');
    const now = 1_000_000;
    const expires = now + GOOGLE_CACHE_TTL_MS['playlist-items'];
    expect(isCacheStale(expires, now + 1000)).toBe(false);
    expect(isCacheStale(expires, expires)).toBe(true);
  });
});

describe('Security, isolation & proxy static compliance checks', () => {
  it('configures /__/auth reverse proxy rewrite in next.config.ts and vercel.json', () => {
    const nextCfg = fs.readFileSync(path.join(process.cwd(), 'next.config.ts'), 'utf8');
    const vercelCfg = fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8');
    expect(nextCfg).toContain('/__/auth/:path*');
    expect(nextCfg).toContain('.firebaseapp.com/__/auth/:path*');
    expect(vercelCfg).toContain('/__/auth/:path*');
  });

  it('locks down firestore.rules as default-deny and avoids non-Google table deletion in googleLocalRepository', () => {
    const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('allow read, write: if false;');

    const repo = fs.readFileSync(
      path.join(process.cwd(), 'modules/google/storage/googleLocalRepository.ts'),
      'utf8'
    );
    expect(repo).not.toContain('db.tracks');
    expect(repo).not.toContain('db.playlists');
    expect(repo).not.toContain('db.downloadJobs');
    expect(repo).not.toContain('db.history');
    expect(repo).not.toContain('db.runtimeStates');
    expect(repo).not.toContain('db.runtimeAssets');

    const apiClient = fs.readFileSync(
      path.join(process.cwd(), 'modules/google/youtube-data/youtubeDataApiClient.ts'),
      'utf8'
    );
    expect(apiClient).not.toContain('activities');
    expect(apiClient).not.toContain("method: 'POST'");
    expect(apiClient).not.toContain("method: 'DELETE'");
    expect(apiClient).not.toContain("method: 'PUT'");
    expect(apiClient).not.toContain("method: 'PATCH'");

    const authCtrl = fs.readFileSync(
      path.join(process.cwd(), 'modules/google/auth/googleConnectionController.ts'),
      'utf8'
    );
    expect(authCtrl).not.toMatch(/\blocalStorage\s*\./);
    expect(authCtrl).not.toMatch(/sessionStorage\.setItem\([^)]*accessToken/i);
  });

  it('keeps firebaseapp.com authDomain on AI Studio *.run.app previews and uses first-party host for custom HTTPS redirect auth', () => {
    const nextCfg = fs.readFileSync(path.join(process.cwd(), 'next.config.ts'), 'utf8');
    const firebaseClient = fs.readFileSync(
      path.join(process.cwd(), 'modules/google/auth/firebaseClient.ts'),
      'utf8'
    );
    expect(nextCfg).not.toContain('firebase-applet-config.json');
    expect(firebaseClient).not.toContain('firebase-applet-config.json');

    expect(
      isEphemeralPreviewHost('ais-dev-73jrxs3kx6vvaxgrmhnzan-570170902561.asia-southeast1.run.app')
    ).toBe(true);
    expect(isEphemeralPreviewHost('localhost')).toBe(true);
    expect(isEphemeralPreviewHost('tm-youtube.vercel.app')).toBe(false);

    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    vi.stubEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'demo-firebase-project');
    vi.stubEnv('NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN', '');
    try {
      Object.defineProperty(globalThis, 'document', {
        value: { referrer: '' },
        configurable: true,
        writable: true,
      });

      // Desktop on AI Studio preview -> must use firebaseapp.com
      Object.defineProperty(globalThis, 'window', {
        value: {
          location: {
            protocol: 'https:',
            host: 'ais-dev-demo.asia-southeast1.run.app',
            hostname: 'ais-dev-demo.asia-southeast1.run.app',
          },
          navigator: { userAgent: 'Mozilla/5.0 Chrome/130.0', platform: 'MacIntel', maxTouchPoints: 0 },
          matchMedia: () => ({ matches: false }),
        },
        configurable: true,
        writable: true,
      });
      expect(resolveEffectiveAuthDomain()).toBe('demo-firebase-project.firebaseapp.com');

      // iPhone on custom production domain -> uses first-party host for /__/auth/* reverse proxy
      Object.defineProperty(globalThis, 'window', {
        value: {
          location: {
            protocol: 'https:',
            host: 'tm-youtube.vercel.app',
            hostname: 'tm-youtube.vercel.app',
          },
          navigator: {
            userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)',
            platform: 'iPhone',
            maxTouchPoints: 5,
          },
          matchMedia: () => ({ matches: false }),
        },
        configurable: true,
        writable: true,
      });
      expect(resolveEffectiveAuthDomain()).toBe('tm-youtube.vercel.app');
    } finally {
      vi.unstubAllEnvs();
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'document', {
        value: originalDocument,
        configurable: true,
        writable: true,
      });
    }
  });
});
