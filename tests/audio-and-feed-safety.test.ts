import { describe, expect, it } from 'vitest';
import { parseFeedXml } from '@/lib/feedParser';
import { hashStringId } from '@/lib/formatters';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';

describe('Audio Playback Guard, Podcast Hashing & Feed XML Safety', () => {
  it('generates UTF-8 safe collision-resistant IDs for same-domain feed URLs', () => {
    const idA = hashStringId('https://feeds.example.com/shows/podcast-alpha-tiếng-việt.xml');
    const idB = hashStringId('https://feeds.example.com/shows/podcast-beta-tiếng-việt.xml');
    expect(idA).not.toBe(idB);
    expect(idA).toMatch(/^[0-9a-f]{16}$/);
  });

  it('parses Atom feeds cleanly without leaking entry titles into feed metadata and blocks private/YouTube enclosures', () => {
    const atomXml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Public Tech Show</title>
        <entry>
          <title>Safe Episode</title>
          <author><name>Guest Speaker</name></author>
          <link rel="enclosure" href="https://cdn.example.org/ep1.mp3" type="audio/mpeg" length="1024000" />
        </entry>
        <entry>
          <title>Blocked Localhost</title>
          <link rel="enclosure" href="http://localhost:9000/secret.mp3" type="audio/mpeg" />
        </entry>
        <entry>
          <title>Blocked YouTube</title>
          <link rel="enclosure" href="https://www.youtube.com/watch?v=aqz-KE-bpKQ" type="video/mp4" />
        </entry>
      </feed>`;

    const parsed = parseFeedXml(atomXml, new URL('https://example.org/atom.xml'));
    expect(parsed.title).toBe('Public Tech Show');
    expect(parsed.author).toBe('example.org');
    expect(parsed.episodes).toHaveLength(1);
    expect(parsed.episodes[0].title).toBe('Safe Episode');
    expect(parsed.episodes[0].id).toMatch(/^ep_[0-9a-f]{16}$/);
  });

  it('rejects YouTube URLs inside audioPlaybackService.playTrack', async () => {
    await expect(
      audioPlaybackService.playTrack({
        id: 'trk_yt_bad',
        title: 'Blocked YT',
        sourceType: 'direct-audio',
        sourceProviderId: 'direct-http',
        url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        rights: 'unknown',
        createdAt: 1,
      })
    ).rejects.toThrow(/YOUTUBE_OFFICIAL_PLAYER_ONLY/);
  });
});
