import { describe, expect, it } from 'vitest';
import { youtubeEmbedUrl } from '@/modules/youtube/utils/youtubeFormat';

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
