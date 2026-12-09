import { describe, expect, it } from 'vitest';
import {
  evaluateSourcePolicy,
  isPrivateOrLoopbackHost,
} from '@/modules/downloader/policies/policyRegistry';
import { checkHlsManifestEncryption } from '@/modules/downloader/providers/hlsProvider';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import { YtDlpProvider } from '@/modules/downloader/providers/ytDlpProvider';
import { getDownloadJobCapabilities } from '@/modules/downloader/transfer/transferManager';
import type { DownloadJobRecord } from '@/storage/db/mediaDb';

describe('Downloader Policy Registry & Provider Isolation', () => {
  it('allows YouTube watch pages through the policy gate (handled by the yt-dlp extractor)', () => {
    const res = evaluateSourcePolicy('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    expect(res.allowed).toBe(true);
    expect(res.status).toBe('allowed');
    expect(res.code).toBe('ALLOWED');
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

  it('routes YouTube page URLs to the yt-dlp extractor and respects disabled provider flags', async () => {
    const ytProvider = new YtDlpProvider();
    expect(ytProvider.match(new URL('https://youtu.be/aqz-KE-bpKQ'))).toBe(true);
    expect(ytProvider.match(new URL('https://www.youtube.com/watch?v=aqz-KE-bpKQ'))).toBe(true);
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
