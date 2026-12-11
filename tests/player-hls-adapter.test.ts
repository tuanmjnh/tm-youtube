import { beforeEach, describe, expect, it, vi } from 'vitest';

const hlsMock = vi.hoisted(() => {
  class FakeHls {
    static isSupported = () => true;
    static Events = { ERROR: 'hlsError' };
    static instances: FakeHls[] = [];
    url: string | null = null;
    element: unknown = null;
    destroyed = false;
    constructor(public config: unknown) {
      FakeHls.instances.push(this);
    }
    on() {
      return undefined;
    }
    loadSource(url: string) {
      this.url = url;
    }
    attachMedia(element: unknown) {
      this.element = element;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { FakeHls };
});

vi.mock('@/modules/player/adapters/hlsLoader', () => ({
  loadHls: async () => hlsMock.FakeHls,
}));

import {
  attachHlsToElement,
  isHlsSource,
  pickAudioRenditionUrl,
} from '@/modules/player/adapters/hlsAudioAdapter';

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
  it('picks the DEFAULT audio rendition from a master playlist', () => {
    expect(pickAudioRenditionUrl(MASTER, 'https://cdn/master.m3u8')).toBe(
      'https://cdn/audio-lo.m3u8'
    );
  });

  it('keeps the fallback for a media playlist', () => {
    expect(pickAudioRenditionUrl('#EXTM3U\n#EXTINF:10,', 'https://cdn/media.m3u8')).toBe(
      'https://cdn/media.m3u8'
    );
  });
});

describe('HLS attaching', () => {
  beforeEach(() => {
    hlsMock.FakeHls.instances = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => MASTER }))
    );
  });

  it('attaches hls.js to the caller-owned element instead of creating another one', async () => {
    const element = {} as HTMLAudioElement;
    const controller = await attachHlsToElement(element, 'https://cdn/master.m3u8', () => undefined);

    expect(hlsMock.FakeHls.instances).toHaveLength(1);
    expect(hlsMock.FakeHls.instances[0].element).toBe(element);
    expect(hlsMock.FakeHls.instances[0].url).toBe('https://cdn/audio-lo.m3u8');

    controller.destroy();
    expect(hlsMock.FakeHls.instances[0].destroyed).toBe(true);
  });
});
