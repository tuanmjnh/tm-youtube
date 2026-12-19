import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyDownloadUrl,
  redactErrorMessage,
  redactUrlForDisplay,
  sanitizeContentDispositionFilename,
} from '@/modules/downloader/domain/urlClassifier';
import { DirectHttpProvider } from '@/modules/downloader/providers/directHttpProvider';
import { HlsProvider } from '@/modules/downloader/providers/hlsProvider';
import { YtDlpProvider } from '@/modules/downloader/providers/ytDlpProvider';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import {
  assertNetworkModeAllowsUrl,
  resetDownloadNetworkModeCache,
  setDownloadNetworkMode,
} from '@/modules/downloader/policies/networkMode';
import { resolveHttpResumePlan } from '@/modules/downloader/transfer/transferManager';
import { assertSafeRemoteUrl, isDisallowedIp } from '@/lib/assertSafeRemoteUrl';

describe('URL classifier and strict provider matching', () => {
  it('classifies direct media, manifests, feeds, content pages, and unknown URLs', () => {
    expect(classifyDownloadUrl('https://cdn.example.org/video.mp4')).toBe('direct-media');
    expect(classifyDownloadUrl('https://cdn.example.org/video.mp4?token=abc&sig=123')).toBe(
      'direct-media'
    );
    expect(classifyDownloadUrl('https://cdn.example.org/track.mp3')).toBe('direct-media');
    expect(classifyDownloadUrl('https://cdn.example.org/live/master.m3u8')).toBe('hls-manifest');
    expect(classifyDownloadUrl('https://cdn.example.org/stream/manifest.mpd')).toBe(
      'dash-manifest'
    );
    expect(classifyDownloadUrl('https://example.org/podcast/feed.xml')).toBe('feed');
    expect(classifyDownloadUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'content-page'
    );
    expect(classifyDownloadUrl('https://vimeo.com/123456')).toBe('content-page');
    expect(classifyDownloadUrl('https://example.org/watch/some-video')).toBe('content-page');
    expect(classifyDownloadUrl('https://example.org/archive.zip')).toBe('unknown');
    expect(classifyDownloadUrl('not-a-url')).toBe('unknown');
    expect(classifyDownloadUrl('javascript:alert(1)')).toBe('unknown');
  });

  it('narrows DirectHttpProvider.match() strictly to direct media extensions', () => {
    const direct = new DirectHttpProvider();
    expect(direct.match(new URL('https://cdn.example.org/file.mp4'))).toBe(true);
    expect(direct.match(new URL('https://cdn.example.org/audio.m4a?sig=1'))).toBe(true);
    expect(direct.match(new URL('https://cdn.example.org/master.m3u8'))).toBe(false);
    expect(direct.match(new URL('https://cdn.example.org/stream.mpd'))).toBe(false);
    expect(direct.match(new URL('https://www.youtube.com/watch?v=abc'))).toBe(false);
    expect(direct.match(new URL('https://example.org/page.html'))).toBe(false);
    expect(direct.match(new URL('https://example.org/archive.pdf'))).toBe(false);
  });

  it('excludes direct media, manifests, and feeds from YtDlpProvider.match()', () => {
    const ytdlp = new YtDlpProvider();
    expect(ytdlp.match(new URL('https://vimeo.com/123456'))).toBe(true);
    expect(ytdlp.match(new URL('https://cdn.example.org/video.mp4'))).toBe(false);
    expect(ytdlp.match(new URL('https://cdn.example.org/master.m3u8'))).toBe(false);
    expect(ytdlp.match(new URL('https://cdn.example.org/stream.mpd'))).toBe(false);
    expect(ytdlp.match(new URL('https://example.org/feed.rss'))).toBe(false);
  });
});

describe('DirectHttpProvider probe semantics & terminal routing', () => {
  beforeEach(() => {
    resetDownloadNetworkModeCache();
    setDownloadNetworkMode('client-only');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not fall back to Range GET when HEAD returns 401 or 403', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new DirectHttpProvider();
    const res = await provider.inspect(
      new URL('https://cdn.example.org/private.mp4'),
      new AbortController().signal
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.capabilities.canDownload).toBe(false);
    expect(res.inspection?.diagnostics.reasonCode).toBe('ACCESS_DENIED');
    expect(res.inspection?.diagnostics.httpStatus).toBe(403);
  });

  it('cancels body immediately when Range GET fallback returns 200 full body', async () => {
    const cancelSpy = vi.fn(async () => undefined);
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      },
      cancel: cancelSpy,
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(
        new Response(body, {
          status: 200,
          headers: {
            'content-type': 'video/mp4',
            'content-length': '10485760',
          },
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const provider = new DirectHttpProvider();
    const res = await provider.inspect(
      new URL('https://cdn.example.org/clip.mp4'),
      new AbortController().signal
    );

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(res.capabilities.canDownload).toBe(true);
    expect(res.capabilities.canResume).toBe(false);
    expect(res.inspection?.diagnostics.probeMethod).toBe('RANGE_GET');
    expect(res.inspection?.diagnostics.httpStatus).toBe(200);
  });

  it('reads case-insensitive Accept-Ranges and Content-Disposition filename', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(null, {
          status: 200,
          headers: {
            'content-type': 'audio/mpeg',
            'content-length': '4096',
            'accept-ranges': 'BYTES',
            'content-disposition': `attachment; filename*=UTF-8''my%20song.mp3`,
          },
        })
      )
    );

    const provider = new DirectHttpProvider();
    const res = await provider.inspect(
      new URL('https://cdn.example.org/opaque.mp3?token=secret'),
      new AbortController().signal
    );

    expect(res.capabilities.canResume).toBe(true);
    expect(res.formats[0]?.suggestedFilename).toBe('my song.mp3');
    expect(res.title).toBe('my song');
    expect(res.inspection?.status).toBe('supported');
  });

  it('returns UNSUPPORTED_MEDIA_TYPE when a direct URL serves text/html', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(null, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      )
    );

    const provider = new DirectHttpProvider();
    const res = await provider.inspect(
      new URL('https://cdn.example.org/fake.mp4'),
      new AbortController().signal
    );

    expect(res.capabilities.canDownload).toBe(false);
    expect(res.inspection?.status).toBe('unsupported');
    expect(res.inspection?.diagnostics.reasonCode).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('preserves terminal CORS/DRM/DASH outcomes in ProviderRegistry without falling through to yt-dlp', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const corsResult = await inspectMediaSource(
      'https://blocked.example.org/video.mp4',
      new AbortController().signal,
      async () => true
    );
    expect(corsResult.providerId).toBe('direct-http');
    expect(corsResult.capabilities.canDownload).toBe(false);
    expect(corsResult.capabilities.requiresProxy).toBe(false);
    expect(corsResult.inspection?.status).toBe('blocked-by-cors');
    expect(corsResult.inspection?.diagnostics.reasonCode).toBe('CORS_OR_NETWORK_RESTRICTION');

    const dashResult = await inspectMediaSource(
      'https://cdn.example.org/stream/manifest.mpd',
      new AbortController().signal,
      async () => true
    );
    expect(dashResult.inspection?.status).toBe('unsupported');
    expect(dashResult.inspection?.urlKind).toBe('dash-manifest');
    expect(dashResult.inspection?.diagnostics.reasonCode).toBe('UNSUPPORTED_MEDIA_TYPE');

    // Zero calls to any server media/proxy route in Client-only mode
    for (const call of fetchSpy.mock.calls) {
      const target = String(call[0]);
      expect(target).not.toContain('/api/downloader/inspect');
      expect(target).not.toContain('/api/downloader/fetch');
      expect(target).not.toContain('/api/ytdlp-proxy');
    }
  });

  it('distinguishes HTTP 403 from CORS errors in HlsProvider', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })));
    const hls = new HlsProvider();
    const res = await hls.inspect(
      new URL('https://cdn.example.org/private.m3u8'),
      new AbortController().signal
    );
    expect(res.capabilities.canDownload).toBe(false);
    expect(res.capabilities.requiresProxy).toBe(false);
    expect(res.inspection?.diagnostics.reasonCode).toBe('ACCESS_DENIED');
  });
});

describe('Client-only guard, resume validators, redaction & SSRF protection', () => {
  beforeEach(() => {
    resetDownloadNetworkModeCache();
    setDownloadNetworkMode('client-only');
  });

  it('blocks server media and proxy routes in Client-only mode', () => {
    expect(() => assertNetworkModeAllowsUrl('/api/downloader/inspect', 'client-only')).toThrow(
      /SERVER_ASSISTED_DISABLED/
    );
    expect(() =>
      assertNetworkModeAllowsUrl('/api/downloader/fetch?url=https://example.org', 'client-only')
    ).toThrow(/SERVER_ASSISTED_DISABLED/);
    expect(() => assertNetworkModeAllowsUrl('/api/ytdlp-proxy?url=https://example.org', 'client-only')).toThrow(
      /SERVER_ASSISTED_DISABLED/
    );
    expect(() =>
      assertNetworkModeAllowsUrl('https://cdn.example.org/video.mp4', 'client-only')
    ).not.toThrow();
  });

  it('resets resume offset to 0 when ETag or Last-Modified validator changes or disappears', () => {
    const etagChanged = resolveHttpResumePlan({
      requestedOffset: 2048,
      status: 206,
      previousEtag: '"v1"',
      etag: '"v2"',
      contentRange: 'bytes 2048-4095/8192',
    });
    expect(etagChanged.offset).toBe(0);

    const etagMissing = resolveHttpResumePlan({
      requestedOffset: 2048,
      status: 206,
      previousEtag: '"v1"',
      etag: null,
      contentRange: 'bytes 2048-4095/8192',
    });
    expect(etagMissing.offset).toBe(0);

    const lastModifiedChanged = resolveHttpResumePlan({
      requestedOffset: 2048,
      status: 206,
      previousLastModified: 'Mon, 01 Jan 2024 00:00:00 GMT',
      lastModified: 'Tue, 02 Jan 2024 00:00:00 GMT',
      contentRange: 'bytes 2048-4095/8192',
    });
    expect(lastModifiedChanged.offset).toBe(0);

    const validatorMatched = resolveHttpResumePlan({
      requestedOffset: 2048,
      status: 206,
      previousEtag: '"v1"',
      etag: '"v1"',
      contentRange: 'bytes 2048-4095/8192',
    });
    expect(validatorMatched.offset).toBe(2048);
  });

  it('redacts query strings and hashes from displayed URLs and error messages', () => {
    expect(redactUrlForDisplay('https://cdn.example.org/video.mp4?token=secret&sig=xyz#part')).toBe(
      'https://cdn.example.org/video.mp4?[redacted]#[redacted]'
    );
    expect(
      redactUrlForDisplay(
        `/api/downloader/fetch?url=${encodeURIComponent(
          'https://cdn.example.org/v.mp4?token=secret'
        )}&format=mp4`
      )
    ).toBe('/api/downloader/fetch → https://cdn.example.org/v.mp4?[redacted]');

    const redactedErr = redactErrorMessage(
      'Fetch failed for https://cdn.example.org/file.mp3?signature=topsecret'
    );
    expect(redactedErr).not.toContain('topsecret');
    expect(redactedErr).toContain('?[redacted]');
  });

  it('sanitizes Content-Disposition filenames safely', () => {
    expect(
      sanitizeContentDispositionFilename(`attachment; filename*="UTF-8''hello%20world.mp4"`)
    ).toBe('hello world.mp4');
    expect(sanitizeContentDispositionFilename(`attachment; filename="../../evil/clip.mp4"`)).toBe(
      'clip.mp4'
    );
    expect(sanitizeContentDispositionFilename(null)).toBeNull();
  });

  it('blocks bracketed IPv6 loopback, trailing-dot localhost, CGNAT, and metadata IPs', async () => {
    expect(isDisallowedIp('[::1]')).toBe(true);
    expect(isDisallowedIp('100.64.0.1')).toBe(true);
    expect(isDisallowedIp('169.254.169.254')).toBe(true);
    expect(isDisallowedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isDisallowedIp('93.184.216.34')).toBe(false);

    await expect(assertSafeRemoteUrl('https://[::1]/secret')).rejects.toThrow(/Private IP/);
    await expect(assertSafeRemoteUrl('https://localhost./secret')).rejects.toThrow(/Private host/);
    await expect(assertSafeRemoteUrl('https://100.64.0.10/secret')).rejects.toThrow(/Private IP/);
    await expect(assertSafeRemoteUrl('https://169.254.169.254/latest/meta-data/')).rejects.toThrow(
      /Private IP/
    );
  });
});
