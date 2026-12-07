import { describe, expect, it } from 'vitest';
import {
  detectRuntimeCapabilities,
  evaluateTranscodeGuardrail,
  getLicenseComplianceMatrix,
} from '@/modules/downloader/workers/extractorCapabilities';
import { WorkerRpcClient } from '@/modules/downloader/workers/workerRpcClient';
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

  it('blocks YouTube URLs inside WorkerRpcClient.inspectInWorker before spawning a worker', async () => {
    const client = new WorkerRpcClient();
    await expect(
      client.inspectInWorker('https://youtu.be/dQw4w9WgXcQ')
    ).rejects.toThrow(/YOUTUBE_OFFICIAL_PLAYER_ONLY/);
    client.terminate();
  });

  it('evaluates runtime capabilities and mobile WASM memory guardrails accurately', () => {
    const caps = detectRuntimeCapabilities();
    expect(caps.recommendedMaxConcurrentWorkers).toBe(1);
    expect(typeof caps.hasJspi).toBe('boolean');

    const youtubeCheck = evaluateTranscodeGuardrail({
      sourceUrl: 'https://youtube.com/live/abc12345',
      estimatedBytes: 1024,
      capabilities: caps,
    });
    expect(youtubeCheck.allowed).toBe(false);
    expect(youtubeCheck.reason).toBe('YOUTUBE_OFFICIAL_PLAYER_ONLY');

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

    const matrix = getLicenseComplianceMatrix();
    expect(matrix.every((entry) => entry.youtubeBlocked)).toBe(true);
  });
});
