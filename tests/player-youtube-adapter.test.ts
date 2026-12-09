import { describe, expect, it } from 'vitest';
import { youtubeEmbedOrigin, mapPlayerState } from '@/modules/player/adapters/youtubeIframeAdapter';

describe('YouTube adapter mapping', () => {
  it('maps the official player states to our status union', () => {
    expect(mapPlayerState(-1)).toBe('loading');
    expect(mapPlayerState(0)).toBe('ended');
    expect(mapPlayerState(1)).toBe('playing');
    expect(mapPlayerState(2)).toBe('paused');
    expect(mapPlayerState(3)).toBe('buffering');
    expect(mapPlayerState(5)).toBe('loading');
  });

  it('uses the official embed origin, and the privacy-enhanced one for kids', () => {
    expect(youtubeEmbedOrigin()).toBe('https://www.youtube.com');
    expect(youtubeEmbedOrigin(true)).toBe('https://www.youtube-nocookie.com');
  });
});
