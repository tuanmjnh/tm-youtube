import { describe, expect, it } from 'vitest';
import { isHlsSource } from '@/modules/player/adapters/hlsAudioAdapter';

describe('HLS detection', () => {
  it('detects the hls-audio source type', () => {
    expect(isHlsSource({ sourceType: 'hls-audio', url: 'https://x/y' } as never)).toBe(true);
  });

  it('detects an .m3u8 URL regardless of source type', () => {
    expect(isHlsSource({ sourceType: 'direct-audio', url: 'https://x/a.M3U8' } as never)).toBe(true);
  });

  it('does not treat a plain mp3 as HLS', () => {
    expect(isHlsSource({ sourceType: 'direct-audio', url: 'https://x/a.mp3' } as never)).toBe(false);
  });
});
