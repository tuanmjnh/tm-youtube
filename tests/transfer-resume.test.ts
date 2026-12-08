import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveHlsSegments } from '@/modules/downloader/providers/hlsProvider';
import { resolveHttpResumePlan, isAudioDownload, shouldFallbackToServer } from '@/modules/downloader/transfer/transferManager';
import { probeVideoDecodingSupport } from '@/modules/video/playback/hlsVideoAdapter';

describe('HTTP Range Resume, HLS Variant Segments & MediaCapabilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates HTTP 206 Content-Range offsets and resets cleanly on mismatch or HTTP 200', () => {
    const valid206 = resolveHttpResumePlan({
      requestedOffset: 1024,
      status: 206,
      etag: '"v1"',
      contentRange: 'bytes 1024-2047/4096',
    });
    expect(valid206).toEqual({
      offset: 1024,
      totalBytes: 4096,
      acceptsRanges: true,
      etag: '"v1"',
      lastModified: undefined,
    });

    const mismatch206 = resolveHttpResumePlan({
      requestedOffset: 1024,
      status: 206,
      contentRange: 'bytes 0-2047/4096',
    });
    expect(mismatch206.offset).toBe(0);
    expect(mismatch206.totalBytes).toBe(4096);

    const serverIgnoredRange200 = resolveHttpResumePlan({
      requestedOffset: 1024,
      status: 200,
      etag: '"v2"',
      contentLength: '8192',
    });
    expect(serverIgnoredRange200.offset).toBe(0);
    expect(serverIgnoredRange200.totalBytes).toBe(8192);
    expect(serverIgnoredRange200.acceptsRanges).toBe(false);
  });

  it('resolves relative HLS segments and blocks encrypted variant playlists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('#EXTM3U\n#EXTINF:4.0,\nseg0.ts\n#EXTINF:4.0,\nsub/seg1.ts\n', {
          status: 200,
        })
      )
    );

    const segments = await resolveHlsSegments('https://cdn.example.org/hls/720p.m3u8');
    expect(segments).toEqual([
      'https://cdn.example.org/hls/seg0.ts',
      'https://cdn.example.org/hls/sub/seg1.ts',
    ]);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://cdn.example.org/key"\nseg0.ts\n', {
          status: 200,
        })
      )
    );

    await expect(
      resolveHlsSegments('https://cdn.example.org/hls/drm.m3u8')
    ).rejects.toThrow(/DRM_OR_PROTECTED_MEDIA/);
  });

  it('falls back gracefully in probeVideoDecodingSupport when MediaCapabilities API is unavailable', async () => {
    const report = await probeVideoDecodingSupport({
      contentType: 'video/mp4; codecs="avc1.42E01E"',
    });
    expect(report.supported).toBe(true);
    expect(typeof report.smooth).toBe('boolean');
  });

  it('only falls back to the server route for real engine failures', () => {
    expect(shouldFallbackToServer(new Error('proxy blocked'))).toBe(true);
    expect(shouldFallbackToServer(new DOMException('Aborted', 'AbortError'))).toBe(false);
    expect(shouldFallbackToServer(new DOMException('full', 'QuotaExceededError'))).toBe(false);
  });

  it('treats an audio-only .webm/.mkv download as a Music track', () => {
    expect(
      isAudioDownload({ audioOnly: true, outputMimeType: 'video/webm', outputName: 'Song.webm' })
    ).toBe(true);
    expect(isAudioDownload({ outputMimeType: 'audio/webm', outputName: 'Song.webm' })).toBe(true);
    expect(isAudioDownload({ outputMimeType: 'video/mp4', outputName: 'Clip.mp4' })).toBe(false);
  });
});
