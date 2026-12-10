import { describe, expect, it } from 'vitest';
import { pickBestAudioFormat, youtubeEmbedUrl } from '@/modules/youtube/utils/youtubeFormat';
import type { MediaFormatDescriptor } from '@/modules/downloader/domain/types';

function format(overrides: Partial<MediaFormatDescriptor>): MediaFormatDescriptor {
  return {
    id: 'x',
    label: 'x',
    isMuxed: false,
    requiresMux: false,
    ...overrides,
  };
}

describe('YouTube embed URL', () => {
  it('uses the standard embed for regular videos', () => {
    expect(youtubeEmbedUrl('abc')).toBe('https://www.youtube.com/embed/abc?rel=0&modestbranding=1');
    expect(youtubeEmbedUrl('abc', { madeForKids: false })).toBe(
      'https://www.youtube.com/embed/abc?rel=0&modestbranding=1'
    );
  });

  it('uses the privacy-enhanced embed for made-for-kids videos', () => {
    expect(youtubeEmbedUrl('abc', { madeForKids: true })).toBe(
      'https://www.youtube-nocookie.com/embed/abc?rel=0&modestbranding=1'
    );
  });
});

describe('YouTube Listen format pick', () => {
  it('picks the highest-bitrate audio-only stream and skips muxed ones', () => {
    const picked = pickBestAudioFormat([
      format({ id: 'muxed', audioCodec: 'mp4a', videoCodec: 'avc1', bitrate: 900_000 }),
      format({ id: 'low', audioCodec: 'opus', container: 'webm', bitrate: 64_000 }),
      format({ id: 'high', audioCodec: 'mp4a', container: 'm4a', bitrate: 129_000 }),
    ]);
    expect(picked?.id).toBe('high');
  });

  it('returns undefined when only video formats exist', () => {
    expect(pickBestAudioFormat([format({ id: 'v', videoCodec: 'avc1', bitrate: 2_000_000 })])).toBe(
      undefined
    );
  });

  it('prefers an m4a/mp4 audio stream over a higher-bitrate webm one', () => {
    const picked = pickBestAudioFormat([
      format({ id: 'webm', audioCodec: 'opus', container: 'webm', bitrate: 160_000 }),
      format({ id: 'm4a', audioCodec: 'mp4a', container: 'm4a', bitrate: 128_000 }),
    ]);
    expect(picked?.id).toBe('m4a');
  });

  it('prefers progressive directUrl streams over HLS or missing-url formats', () => {
    const picked = pickBestAudioFormat([
      format({ id: 'no-url', audioCodec: 'mp4a', container: 'm4a', bitrate: 256_000 }),
      format({
        id: 'hls',
        audioCodec: 'mp4a',
        container: 'm4a',
        bitrate: 192_000,
        protocol: 'm3u8_native',
        directUrl: 'https://manifest.googlevideo.com/api/manifest/hls_variant/master.m3u8',
      }),
      format({
        id: 'progressive',
        audioCodec: 'mp4a',
        container: 'm4a',
        bitrate: 128_000,
        protocol: 'https',
        directUrl: 'https://rr1.googlevideo.com/videoplayback?itag=140',
      }),
    ]);
    expect(picked?.id).toBe('progressive');
  });
});
