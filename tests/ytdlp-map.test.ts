import { describe, expect, it } from 'vitest';
import { BEST_MERGED_FORMAT_ID, buildYtDlpDescriptor, ytDlpDownloadOptions } from '@/modules/downloader/extractors/ytDlpMap';

const info = {
  title: 'Sample',
  uploader: 'Uploader',
  formats: [
    { format_id: 'sb0', ext: 'mhtml', protocol: 'mhtml', vcodec: 'none', acodec: 'none' },
    { format_id: '137', ext: 'mp4', vcodec: 'avc1', acodec: 'none', height: 1080, tbr: 4000 },
    { format_id: '136', ext: 'mp4', vcodec: 'avc1', acodec: 'none', height: 720, tbr: 2000 },
    { format_id: '18', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 360, tbr: 600 },
    {
      format_id: '140',
      ext: 'm4a',
      vcodec: 'none',
      acodec: 'mp4a',
      abr: 130,
      protocol: 'https',
      url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
    },
  ],
};

describe('ytDlpMap descriptor builder', () => {
  it('puts the merged format first and keeps audio-only formats', () => {
    const desc = buildYtDlpDescriptor(info, 'https://youtu.be/x', 'client');
    expect(desc.engine).toBe('client');
    expect(desc.formats[0]?.id).toBe(BEST_MERGED_FORMAT_ID);
    const audio140 = desc.formats.find((f) => f.id === '140');
    expect(audio140?.mimeType).toBe('audio/mp4');
    expect(audio140?.directUrl).toBe('https://rr1.googlevideo.com/videoplayback?itag=140');
    expect(audio140?.protocol).toBe('https');
    expect(desc.mediaType).toBe('audio-video');
    expect(desc.capabilities.canDownload).toBe(true);
  });

  it('drops non-media protocols and dedupes by container, height and audio presence', () => {
    const desc = buildYtDlpDescriptor(info, 'https://youtu.be/x', 'server');
    expect(desc.formats.some((f) => f.id === 'sb0')).toBe(false);
    // 136 (720p no audio) survives; 137 (1080p no audio) is a different bucket, so both stay.
    expect(desc.formats.some((f) => f.id === '136')).toBe(true);
    expect(desc.formats.some((f) => f.id === '137')).toBe(true);
  });

  it('rejects playlists and URLs without usable formats', () => {
    expect(() =>
      buildYtDlpDescriptor({ entries: [{ title: 'a' }, { title: 'b' }] }, 'https://youtu.be/x', 'client')
    ).toThrow(/Playlists/);
    expect(() => buildYtDlpDescriptor({ formats: [] }, 'https://youtu.be/x', 'client')).toThrow(
      /No downloadable formats/
    );
  });

  it('merges to mp4 and disables playlists for the merged pseudo-format', () => {
    expect(ytDlpDownloadOptions(BEST_MERGED_FORMAT_ID)).toMatchObject({
      format: BEST_MERGED_FORMAT_ID,
      merge_output_format: 'mp4',
      noplaylist: true,
    });
  });
});
