import { describe, expect, it } from 'vitest';
import { youtubePlayerHref, youtubeWatchHref } from '@/modules/youtube/utils/youtubeFormat';

describe('youtubeWatchHref', () => {
  it('points at the in-place home player, not the watch route', () => {
    expect(youtubeWatchHref('aqz-KE-bpKQ')).toBe('/?v=aqz-KE-bpKQ');
  });
});

describe('youtubePlayerHref', () => {
  it('keeps the existing search params when selecting a video', () => {
    expect(youtubePlayerHref('abc123', 'q=music&v=old')).toBe('/?q=music&v=abc123');
  });

  it('works with no current search', () => {
    expect(youtubePlayerHref('abc123')).toBe('/?v=abc123');
  });
});
