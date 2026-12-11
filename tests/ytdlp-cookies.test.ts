import { describe, expect, it } from 'vitest';
import { hasCookies, readCookiesFromEnv } from '@/lib/ytdlpCookies';

const JAR = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\tabc\n';

describe('ytdlpCookies', () => {
  it('reads plain cookies.txt from YOUTUBE_COOKIES', () => {
    expect(readCookiesFromEnv({ YOUTUBE_COOKIES: JAR })).toBe(JAR);
  });

  it('decodes YOUTUBE_COOKIES_B64 and prefers it over the raw value', () => {
    const encoded = Buffer.from(JAR, 'utf8').toString('base64');
    expect(readCookiesFromEnv({ YOUTUBE_COOKIES: 'stale', YOUTUBE_COOKIES_B64: encoded })).toBe(JAR);
  });

  it('returns an empty string when nothing is configured', () => {
    expect(readCookiesFromEnv({})).toBe('');
  });

  it('only treats a youtube cookie jar as usable', () => {
    expect(hasCookies(JAR)).toBe(true);
    expect(hasCookies('')).toBe(false);
    expect(hasCookies('SID=abc')).toBe(false);
    expect(hasCookies('.example.com\tTRUE\t/\tTRUE\t0\tSID\tabc')).toBe(false);
  });
});
