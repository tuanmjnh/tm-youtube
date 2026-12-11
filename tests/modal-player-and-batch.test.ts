import { describe, expect, it, vi } from 'vitest';
import { createPlayerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { usePlayerStore } from '@/stores/player-store';
import { registerVideoModalStopper, useUiStore } from '@/stores/ui-store';
import {
  getMaxConcurrentDownloads,
  parseBatchUrls,
  setMaxConcurrentDownloads,
} from '@/modules/downloader/transfer/transferManager';
import { capabilityFor } from '@/modules/player/domain/playbackSource';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';

function createStubAdapter(): PlaybackAdapter {
  return {
    kind: 'audio',
    capabilities: capabilityFor('audio'),
    attach: vi.fn().mockResolvedValue(undefined),
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn(),
  };
}

describe('Shared Modal Player mutual exclusion & batch downloader', () => {
  it('closes audio modals and calls playback stopper when opening video modal', () => {
    const stopper = vi.fn();
    registerVideoModalStopper(stopper);
    useUiStore.setState({
      fullPlayerOpen: true,
      queueSheetOpen: true,
      videoModalTarget: null,
    });

    useUiStore.getState().openVideoModal({
      title: 'Sample Video',
      opfsKey: 'sample.mp4',
      isHls: false,
    });

    expect(stopper).toHaveBeenCalledTimes(1);
    const ui = useUiStore.getState();
    expect(ui.videoModalTarget?.title).toBe('Sample Video');
    expect(ui.fullPlayerOpen).toBe(false);
    expect(ui.queueSheetOpen).toBe(false);

    registerVideoModalStopper(null);
    useUiStore.getState().closeVideoModal();
  });

  it('closes active video modal when audio playback starts via global playerCoordinator', async () => {
    const coord = createPlayerCoordinator(usePlayerStore);
    coord.registerAdapterFactory('audio', () => createStubAdapter());
    coord.setHostElement({} as HTMLElement);

    useUiStore.setState({
      videoModalTarget: { title: 'Video Playing', opfsKey: 'vid.mp4' },
    });

    await coord.selectTrack({
      id: 'trk_1',
      title: 'Audio Track',
      artist: 'Artist',
      sourceType: 'direct-audio',
      sourceProviderId: 'direct-http',
      url: 'https://example.com/song.mp3',
      rights: 'user-owned',
      createdAt: 1,
    });

    expect(useUiStore.getState().videoModalTarget).toBeNull();
    coord.stopPlayback({ clearSession: true });
  });

  it('parses multi-line batch URLs with trimming, # comments, and deduplication', () => {
    const raw = `
      # First batch
      https://example.com/a.mp4
      
      https://example.com/b.mp3
      https://example.com/a.mp4
        # inline comment
      https://example.com/c.m3u8
    `;

    expect(parseBatchUrls(raw)).toEqual([
      'https://example.com/a.mp4',
      'https://example.com/b.mp3',
      'https://example.com/c.m3u8',
    ]);
  });

  it('clamps parallel download concurrency strictly between 1 and 10', () => {
    setMaxConcurrentDownloads(0);
    expect(getMaxConcurrentDownloads()).toBe(1);

    setMaxConcurrentDownloads(25);
    expect(getMaxConcurrentDownloads()).toBe(10);

    setMaxConcurrentDownloads(7.8);
    expect(getMaxConcurrentDownloads()).toBe(7);

    setMaxConcurrentDownloads(3);
    expect(getMaxConcurrentDownloads()).toBe(3);
  });
});
