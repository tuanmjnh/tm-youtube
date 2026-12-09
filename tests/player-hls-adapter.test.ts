import { describe, expect, it } from 'vitest';
import { isHlsSource, pickAudioRenditionUrl } from '@/modules/player/adapters/hlsAudioAdapter';

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-lo",NAME="Default",DEFAULT=YES,URI="https://cdn/audio-lo.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-hi",NAME="Default",URI="https://cdn/audio-hi.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=2836900,CODECS="mp4a.40.2,avc1.640020",RESOLUTION=960x540
https://cdn/video-540.m3u8`;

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

describe('audio rendition selection', () => {
  it('picks the DEFAULT audio rendition so video segments are never fetched', () => {
    expect(pickAudioRenditionUrl(MASTER, 'https://cdn/master.m3u8')).toBe('https://cdn/audio-lo.m3u8');
  });

  it('falls back to the first audio rendition when none is marked DEFAULT', () => {
    const noDefault = MASTER.replace('DEFAULT=YES,', '');
    expect(pickAudioRenditionUrl(noDefault, 'x')).toBe('https://cdn/audio-lo.m3u8');
  });

  it('keeps a media playlist that has no separate audio group', () => {
    const media = '#EXTM3U\n#EXTINF:4,\nseg1.m4s';
    expect(pickAudioRenditionUrl(media, 'https://cdn/media.m3u8')).toBe('https://cdn/media.m3u8');
  });

  it('keeps the original URL when the master only has muxed variants', () => {
    const muxed = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8';
    expect(pickAudioRenditionUrl(muxed, 'https://cdn/m.m3u8')).toBe('https://cdn/m.m3u8');
  });
});
