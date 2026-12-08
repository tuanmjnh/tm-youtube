import { describe, expect, it } from 'vitest';
import {
  isYouTubeHost,
  isYouTubeUrl,
  parseYouTubeUrl,
  YouTubePolicyGuard,
} from '@/modules/youtube/policies/youtubePolicyGuard';

describe('YouTubePolicyGuard & Isolation Boundary', () => {
  it('identifies official YouTube hosts and subdomains', () => {
    expect(isYouTubeHost('youtube.com')).toBe(true);
    expect(isYouTubeHost('www.youtube.com')).toBe(true);
    expect(isYouTubeHost('m.youtube.com')).toBe(true);
    expect(isYouTubeHost('music.youtube.com')).toBe(true);
    expect(isYouTubeHost('youtu.be')).toBe(true);
    expect(isYouTubeHost('www.youtube-nocookie.com')).toBe(true);
    expect(isYouTubeHost('example.com')).toBe(false);
    expect(isYouTubeHost('notyoutube.com')).toBe(false);
  });

  it('detects YouTube URLs reliably and ignores non-YouTube URLs', () => {
    const blocked = [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'http://youtube.com/watch?v=dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      'https://YOUTU.BE/dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abc123',
      '  https://www.youtube.com/shorts/dQw4w9WgXcQ  ',
    ];
    for (const url of blocked) {
      expect(isYouTubeUrl(url), url).toBe(true);
    }
    expect(isYouTubeUrl('https://cdn.example.com/audio/podcast.mp3')).toBe(false);
    expect(isYouTubeUrl('https://mytube.example.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isYouTubeUrl('not a valid url')).toBe(false);
  });

  it('parses standard, short, shorts, embed, live, playlist, and channel URLs', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=PL1234')).toEqual({
      type: 'video',
      videoId: 'aqz-KE-bpKQ',
      playlistId: 'PL1234',
    });
    expect(parseYouTubeUrl('https://youtu.be/YE7VzlLtp-4?t=12')).toEqual({
      type: 'video',
      videoId: 'YE7VzlLtp-4',
    });
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/abcdefghijk')).toEqual({
      type: 'video',
      videoId: 'abcdefghijk',
    });
    expect(parseYouTubeUrl('https://www.youtube.com/embed/aqz-KE-bpKQ')).toEqual({
      type: 'video',
      videoId: 'aqz-KE-bpKQ',
    });
    expect(parseYouTubeUrl('https://www.youtube.com/live/live123456')).toEqual({
      type: 'video',
      videoId: 'live123456',
    });
    expect(parseYouTubeUrl('https://www.youtube.com/playlist?list=PLabcdef1234')).toEqual({
      type: 'playlist',
      playlistId: 'PLabcdef1234',
    });
    expect(parseYouTubeUrl('https://www.youtube.com/channel/UC1234567890')).toEqual({
      type: 'channel',
      channelId: 'UC1234567890',
    });
  });

  it('no longer throws for YouTube URLs from the downloader (extractor handles them)', () => {
    expect(YouTubePolicyGuard).not.toHaveProperty('assertNotYouTubeForDownload');
    expect(isYouTubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ')).toBe(true);
  });
});
