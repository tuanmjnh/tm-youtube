import { describe, expect, it } from 'vitest';
import {
  detectRuntimeCapabilities,
  evaluateTranscodeGuardrail,
  getLicenseComplianceMatrix,
} from '@/modules/downloader/workers/extractorCapabilities';
import { attachStandaloneVideoSource } from '@/modules/video/playback/hlsVideoAdapter';

describe('Standalone Video & Worker RPC Guardrails', () => {
  it('blocks YouTube URLs inside attachStandaloneVideoSource before loading hls.js', async () => {
    const fakeVideo = {} as HTMLVideoElement;
    await expect(
      attachStandaloneVideoSource(fakeVideo, {
        src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        isHls: true,
      })
    ).rejects.toThrow(/YOUTUBE_OFFICIAL_PLAYER_ONLY/);
  });

  it('evaluates runtime capabilities and mobile WASM memory guardrails accurately', () => {
    const caps = detectRuntimeCapabilities();
    expect(caps.recommendedMaxConcurrentWorkers).toBe(1);
    expect(typeof caps.hasJspi).toBe('boolean');

    const mobileLowMemCaps = {
      ...caps,
      deviceMemoryGb: 2,
      isLowMemoryDevice: true,
      recommendedMaxWasmSizeMb: 128,
    };
    const oversizeCheck = evaluateTranscodeGuardrail({
      estimatedBytes: 250 * 1024 * 1024,
      capabilities: mobileLowMemCaps,
    });
    expect(oversizeCheck.allowed).toBe(false);
    expect(oversizeCheck.preferStreamCopy).toBe(true);
    expect(oversizeCheck.maxAllowedMb).toBe(128);

    const youtubeSize = evaluateTranscodeGuardrail({
      sourceUrl: 'https://youtube.com/watch?v=abc12345',
      estimatedBytes: 1024,
      capabilities: caps,
    });
    expect(youtubeSize.allowed).toBe(true);

    const matrix = getLicenseComplianceMatrix();
    expect(matrix.map((entry) => entry.id)).toEqual(['yt-dlp-wasm', 'ffmpeg-wasm']);
    expect(matrix[0].status).toBe('active');
  });
});
