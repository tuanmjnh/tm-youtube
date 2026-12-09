import { describe, expect, it } from 'vitest';
import {
  evaluateSourcePolicy,
  isPrivateOrLoopbackHost,
} from '@/modules/downloader/policies/policyRegistry';
import { checkHlsManifestEncryption } from '@/modules/downloader/providers/hlsProvider';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import { YtDlpProvider } from '@/modules/downloader/providers/ytDlpProvider';
import { getDownloadJobCapabilities, shouldCreateAudioTrack } from '@/modules/downloader/transfer/transferManager';
import type { DownloadJobRecord } from '@/storage/db/mediaDb';

describe('Downloader Policy Registry & Provider Isolation', () => {
  it('blocks the whole YouTube host family from generic download jobs', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      'https://youtu.be/aqz-KE-bpKQ',
      'https://m.youtube.com/watch?v=aqz-KE-bpKQ',
      'https://music.youtube.com/watch?v=aqz-KE-bpKQ',
      'https://gaming.youtube.com/watch?v=aqz-KE-bpKQ',
      // Root-zone trailing dot must not slip past the host match.
      'https://www.youtube.com./watch?v=aqz-KE-bpKQ',
    ]) {
      const res = evaluateSourcePolicy(url);
      expect(res.allowed, url).toBe(false);
      expect(res.status, url).toBe('blocked');
      expect(res.code, url).toBe('YOUTUBE_OFFICIAL_PLAYER_ONLY');
    }
  });

  it('blocks private IPv4/IPv6/loopback hosts to prevent SSRF', () => {
    expect(isPrivateOrLoopbackHost('localhost')).toBe(true);
    expect(isPrivateOrLoopbackHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrLoopbackHost('10.0.0.5')).toBe(true);
    expect(isPrivateOrLoopbackHost('192.168.1.10')).toBe(true);
    expect(isPrivateOrLoopbackHost('172.16.0.1')).toBe(true);
    expect(isPrivateOrLoopbackHost('169.254.169.254')).toBe(true);
    expect(isPrivateOrLoopbackHost('[::1]')).toBe(true);
    expect(isPrivateOrLoopbackHost('media.local')).toBe(true);
    expect(isPrivateOrLoopbackHost('cdn.example.org')).toBe(false);

    const localEval = evaluateSourcePolicy('http://127.0.0.1:8080/audio.mp3');
    expect(localEval.allowed).toBe(false);
    expect(localEval.code).toBe('SOURCE_DOWNLOAD_NOT_PERMITTED');
  });

  it('allows valid HTTPS URLs and warns on plain HTTP URLs', () => {
    const httpsRes = evaluateSourcePolicy('https://cdn.example.org/track.mp3');
    expect(httpsRes.allowed).toBe(true);
    expect(httpsRes.warnings).toHaveLength(0);

    const httpRes = evaluateSourcePolicy('http://cdn.example.org/track.mp3');
    expect(httpRes.allowed).toBe(true);
    expect(httpRes.warnings.length).toBeGreaterThan(0);
  });

  it('rejects unsupported non-http protocols and empty URLs', () => {
    expect(evaluateSourcePolicy('').code).toBe('INVALID_URL');
    expect(evaluateSourcePolicy('file:///etc/passwd').code).toBe('INVALID_URL');
    expect(evaluateSourcePolicy('javascript:alert(1)').code).toBe('INVALID_URL');
  });

  it('keeps YouTube audio out of the Music library even for pre-existing jobs', () => {
    expect(
      shouldCreateAudioTrack({
        audioOnly: true,
        outputMimeType: 'audio/webm',
        outputName: 'song.webm',
        sourceUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      })
    ).toBe(false);
    expect(
      shouldCreateAudioTrack({
        audioOnly: true,
        outputMimeType: 'audio/mpeg',
        outputName: 'episode.mp3',
        sourceUrl: 'https://cdn.example.org/episode.mp3',
      })
    ).toBe(true);
    // Server-engine jobs store the target inside the fetch proxy's url param.
    expect(
      shouldCreateAudioTrack({
        audioOnly: true,
        outputMimeType: 'audio/webm',
        outputName: 'song.webm',
        sourceUrl: `/api/downloader/fetch?url=${encodeURIComponent(
          'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
        )}`,
      })
    ).toBe(false);
  });

  it('blocks encrypted HLS manifests while allowing METHOD=NONE or unencrypted VOD', () => {
    expect(
      checkHlsManifestEncryption('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://x.com/k"\nseg0.ts')
    ).toBe(true);
    expect(
      checkHlsManifestEncryption('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x"\nseg0.ts')
    ).toBe(true);
    expect(
      checkHlsManifestEncryption('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:6,\nseg0.ts')
    ).toBe(false);
    expect(checkHlsManifestEncryption('#EXTM3U\n#EXTINF:6,\nseg0.ts')).toBe(false);
  });

  it('stops YouTube at the policy gate before any provider is dispatched', async () => {
    const controller = new AbortController();
    const descriptor = await inspectMediaSource(
      'https://youtu.be/aqz-KE-bpKQ',
      controller.signal,
      async () => true
    );
    expect(descriptor.formats).toHaveLength(0);
    expect(descriptor.providerId).toBe('policy-gate');
    expect(descriptor.policy.code).toBe('YOUTUBE_OFFICIAL_PLAYER_ONLY');
    expect(descriptor.capabilities.canDownload).toBe(false);
  });

  it('keeps non-YouTube page URLs with the yt-dlp extractor and respects disabled provider flags', async () => {
    const ytProvider = new YtDlpProvider();
    expect(ytProvider.match(new URL('https://vimeo.com/123456'))).toBe(true);
    // Direct media files stay with DirectHttpProvider.
    expect(ytProvider.match(new URL('https://cdn.example.org/episode.mp3'))).toBe(false);

    const controller = new AbortController();
    const disabledDesc = await inspectMediaSource(
      'https://cdn.example.org/stream/master.m3u8',
      controller.signal,
      async (id) => id !== 'hls'
    );
    expect(disabledDesc.policy.status).toBe('blocked');
    expect(disabledDesc.providerId).toBe('hls');
    expect(disabledDesc.capabilities.canDownload).toBe(false);
  });

  it('derives accurate DownloadJobCapabilities from job status', () => {
    const baseJob: DownloadJobRecord = {
      id: 'job_1',
      sourceUrl: 'https://cdn.example.org/a.mp3',
      providerId: 'direct-http',
      sourceTitle: 'Sample',
      formatId: 'mp3',
      outputName: 'Sample.mp3',
      status: 'downloading',
      bytesDownloaded: 1024,
      createdAt: 1,
      updatedAt: 1,
      opfsKey: 'job_1_Sample.mp3',
    };

    expect(getDownloadJobCapabilities(baseJob)).toMatchObject({
      canPause: true,
      canResume: false,
      canCancel: true,
      canExport: false,
    });

    expect(getDownloadJobCapabilities({ ...baseJob, status: 'paused' })).toMatchObject({
      canPause: false,
      canResume: true,
      canCancel: true,
      canExport: false,
    });

    expect(getDownloadJobCapabilities({ ...baseJob, status: 'completed' })).toMatchObject({
      canPause: false,
      canResume: false,
      canCancel: false,
      canExport: true,
      canDeleteFile: true,
    });

    // yt-dlp-wasm cannot abort: a client job keeps downloading after abort, so "pause"
    // would silently throw the bytes away. Cancel stays (it discards the result).
    expect(getDownloadJobCapabilities({ ...baseJob, engine: 'client' })).toMatchObject({
      canPause: false,
      canCancel: true,
    });
  });
});
