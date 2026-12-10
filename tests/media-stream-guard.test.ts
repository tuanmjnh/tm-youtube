import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDirectAudioStreamUrl,
  isAllowedMediaStreamHost,
  mediaStreamRequestDenial,
} from '@/lib/mediaStreamGuard';

describe('mediaStreamGuard', () => {
  const prevProxyKey = process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY;

  afterEach(() => {
    if (prevProxyKey === undefined) {
      delete process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY;
    } else {
      process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY = prevProxyKey;
    }
  });

  it('allows only verified googlevideo CDN hosts', () => {
    expect(isAllowedMediaStreamHost('rr2---sn-4g5ednsd.googlevideo.com')).toBe(true);
    expect(isAllowedMediaStreamHost('manifest.googlevideo.com.')).toBe(true);
    expect(isAllowedMediaStreamHost('googlevideo.com')).toBe(true);

    expect(isAllowedMediaStreamHost('localhost')).toBe(false);
    expect(isAllowedMediaStreamHost('127.0.0.1')).toBe(false);
    expect(isAllowedMediaStreamHost('evilgooglevideo.com')).toBe(false);
    expect(isAllowedMediaStreamHost('example.com')).toBe(false);
  });

  it('blocks cross-site callers and unverified external callers while allowing same-origin audio requests', () => {
    expect(
      mediaStreamRequestDenial({
        fetchSite: 'cross-site',
        requestHost: 'app.example.com',
        referer: 'https://app.example.com/',
        origin: 'https://app.example.com',
        providedKey: null,
      })?.status
    ).toBe(403);

    expect(
      mediaStreamRequestDenial({
        fetchSite: null,
        requestHost: 'app.example.com',
        referer: null,
        origin: null,
        providedKey: null,
      })?.status
    ).toBe(403);

    expect(
      mediaStreamRequestDenial({
        fetchSite: 'same-origin',
        requestHost: 'app.example.com',
        referer: 'https://app.example.com/',
        origin: null,
        providedKey: null,
      })
    ).toBeNull();

    // Fallback when embedded WebView omits Sec-Fetch-Site but sends matching Referer
    expect(
      mediaStreamRequestDenial({
        fetchSite: null,
        requestHost: 'app.example.com',
        referer: 'https://app.example.com/?v=abc',
        origin: null,
        providedKey: null,
      })
    ).toBeNull();
  });

  it('enforces YTDLP_PROXY_KEY when configured and builds stream URL safely', () => {
    expect(
      mediaStreamRequestDenial({
        fetchSite: 'same-origin',
        requestHost: 'app.example.com',
        referer: null,
        origin: null,
        providedKey: 'wrong',
        requiredKey: 'secret123',
      })?.status
    ).toBe(401);

    expect(
      mediaStreamRequestDenial({
        fetchSite: 'same-origin',
        requestHost: 'app.example.com',
        referer: null,
        origin: null,
        providedKey: 'secret123',
        requiredKey: 'secret123',
      })
    ).toBeNull();

    delete process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY;
    expect(buildDirectAudioStreamUrl('https://rr1.googlevideo.com/videoplayback?id=1')).toBe(
      '/api/media/stream?url=https%3A%2F%2Frr1.googlevideo.com%2Fvideoplayback%3Fid%3D1'
    );

    process.env.NEXT_PUBLIC_YTDLP_PROXY_KEY = 'pub-key';
    expect(buildDirectAudioStreamUrl('https://rr1.googlevideo.com/videoplayback?id=1')).toBe(
      '/api/media/stream?url=https%3A%2F%2Frr1.googlevideo.com%2Fvideoplayback%3Fid%3D1&key=pub-key'
    );
  });
});
