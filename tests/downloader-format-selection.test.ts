import { describe, expect, it } from 'vitest';
import { pickBestFormat } from '@/modules/downloader/formatSelection';
import { BEST_MERGED_FORMAT_ID } from '@/modules/downloader/extractors/ytDlpMap';
import type { MediaFormatDescriptor } from '@/modules/downloader/domain/types';

function format(partial: Partial<MediaFormatDescriptor> & { id: string }): MediaFormatDescriptor {
  return {
    label: partial.id,
    isMuxed: false,
    requiresMux: false,
    ...partial,
  };
}

describe('pickBestFormat', () => {
  it('prefers the merged yt-dlp format for video batches', () => {
    const merged = format({ id: BEST_MERGED_FORMAT_ID, container: 'mp4' });
    const variants = [
      merged,
      format({ id: '137', container: 'mp4', videoCodec: 'avc1', height: 1080 }),
      format({ id: '18', container: 'mp4', videoCodec: 'avc1', audioCodec: 'mp4a', height: 360, isMuxed: true }),
    ];
    expect(pickBestFormat(variants, 'video')?.id).toBe(BEST_MERGED_FORMAT_ID);
  });

  it('falls back to the tallest muxed stream for video when no merged format exists', () => {
    const variants = [
      format({ id: 'low', container: 'mp4', videoCodec: 'avc1', audioCodec: 'mp4a', height: 360, isMuxed: true }),
      format({ id: 'high', container: 'webm', videoCodec: 'vp9', audioCodec: 'opus', height: 1080, isMuxed: true }),
      format({ id: 'silent', container: 'mp4', videoCodec: 'avc1', height: 2160 }),
    ];
    expect(pickBestFormat(variants, 'video')?.id).toBe('high');
  });

  it('picks the highest-bitrate audio-only stream for audio batches', () => {
    const variants = [
      format({ id: '137', container: 'mp4', videoCodec: 'avc1', height: 1080 }),
      format({ id: '140', container: 'm4a', audioCodec: 'mp4a', bitrate: 129000 }),
      format({ id: '251', container: 'webm', audioCodec: 'opus', bitrate: 160000 }),
    ];
    expect(pickBestFormat(variants, 'audio')?.id).toBe('251');
  });

  it('falls back to a muxed stream when the source has no audio-only format', () => {
    const variants = [
      format({ id: '1080', container: 'mp4', videoCodec: 'avc1', audioCodec: 'mp4a', height: 1080, isMuxed: true }),
      format({ id: '360', container: 'mp4', videoCodec: 'avc1', audioCodec: 'mp4a', height: 360, isMuxed: true }),
    ];
    expect(pickBestFormat(variants, 'audio')?.id).toBe('360');
  });

  it('returns undefined for an empty format list', () => {
    expect(pickBestFormat([], 'video')).toBeUndefined();
  });
});
