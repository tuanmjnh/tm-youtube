import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { createPlayerCoordinator } from '@/modules/player/controller/playerCoordinator';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import type { PlaybackSource } from '@/modules/player/domain/playbackSource';
import type { PlayerStoreState } from '@/stores/player-store';

function createTestStore() {
  return create<PlayerStoreState>((set) => ({
    status: 'idle',
    currentTrack: null,
    currentSource: null,
    positionSeconds: 0,
    durationSeconds: 0,
    volume: 0.9,
    muted: false,
    repeat: 'off',
    shuffle: false,
    queueIds: [],
    originalQueueIds: [],
    queueIndex: -1,
    sleepTimerEndsAt: null,
    lastError: null,
    tracksById: {},
    sourceKind: null,
    capabilities: null,
    setTracksMap: () => undefined,
    patchState: (partial) => set((state) => ({ ...state, ...partial })),
  }));
}

describe('exclusive listen/audio and video handoff', () => {
  let events: string[];

  beforeEach(() => {
    events = [];
  });

  function makeCoordinatorWithAudioAndYouTube(store: ReturnType<typeof createTestStore>) {
    const coordinator = createPlayerCoordinator(store);
    coordinator.setHostElement({} as HTMLElement);

    let activeAudioPlaying = false;
    let activeYouTubePlaying = false;

    const audioFactory = (): PlaybackAdapter => ({
      kind: 'audio',
      capabilities: {
        seek: true,
        volume: true,
        mute: true,
        queue: true,
        repeat: true,
        shuffle: true,
        sleepTimer: true,
      },
      attach: async (_host, source) => {
        events.push(`audio:attach:${source.id}`);
        if (source.kind === 'audio') {
          store.getState().patchState({
            currentTrack: source.track,
            queueIds: source.queue?.map((t) => t.id) ?? [source.track.id],
          });
        }
      },
      play: async () => {
        activeAudioPlaying = true;
        events.push('audio:play');
        store.getState().patchState({ status: 'playing' });
      },
      pause: () => {
        activeAudioPlaying = false;
        events.push('audio:pause');
        store.getState().patchState({ status: 'paused' });
      },
      suspend: () => {
        activeAudioPlaying = false;
        events.push('audio:suspend');
      },
      stop: () => {
        activeAudioPlaying = false;
        events.push('audio:stop');
      },
      destroy: () => {
        events.push('audio:destroy');
      },
    });

    const ytFactory = (): PlaybackAdapter => ({
      kind: 'youtube-embed',
      capabilities: {
        seek: true,
        volume: true,
        mute: true,
        queue: false,
        repeat: false,
        shuffle: false,
        sleepTimer: false,
      },
      attach: async (_host, source, _emit, options) => {
        events.push(`yt:attach:${source.id}:${options?.origin ?? 'default'}`);
      },
      updateSource: (source, _emit, options) => {
        events.push(`yt:update:${source.id}:${options?.origin ?? 'default'}`);
        return true;
      },
      play: async () => {
        activeYouTubePlaying = true;
        events.push('yt:play');
        store.getState().patchState({ status: 'playing' });
      },
      pause: () => {
        activeYouTubePlaying = false;
        events.push('yt:pause');
        store.getState().patchState({ status: 'paused' });
      },
      stop: () => {
        activeYouTubePlaying = false;
        events.push('yt:stop');
      },
      destroy: () => {
        events.push('yt:destroy');
      },
    });

    coordinator.registerAdapterFactory('audio', audioFactory);
    coordinator.registerAdapterFactory('youtube-embed', ytFactory);
    coordinator.registerAdapterFactory('video', () => ({
      kind: 'video',
      capabilities: {
        seek: true,
        volume: true,
        mute: true,
        queue: false,
        repeat: false,
        shuffle: false,
        sleepTimer: false,
      },
      attach: async (_host, source) => {
        events.push(`video:attach:${source.id}`);
      },
      play: async () => {
        events.push('video:play');
        store.getState().patchState({ status: 'playing' });
      },
      pause: () => {
        events.push('video:pause');
      },
      stop: () => {
        events.push('video:stop');
      },
      destroy: () => {
        events.push('video:destroy');
      },
    }));

    return {
      coordinator,
      isAudioPlaying: () => activeAudioPlaying,
      isYouTubePlaying: () => activeYouTubePlaying,
    };
  }

  it('suspends Listen audio and preserves queue/track when switching to YouTube video', async () => {
    const store = createTestStore();
    const { coordinator, isAudioPlaying, isYouTubePlaying } = makeCoordinatorWithAudioAndYouTube(store);

    const track = { id: 'yt_abc', title: 'Listen Track' } as never;
    await coordinator.selectTrack(track, [track]);
    expect(isAudioPlaying()).toBe(true);
    store.getState().patchState({ positionSeconds: 67 });

    const ytSource: PlaybackSource = {
      kind: 'youtube-embed',
      id: 'yt_vid_1',
      videoId: 'vid_1',
      title: 'Video 1',
    };
    await coordinator.selectSource(ytSource, { autoplay: true, origin: 'user-action' });

    expect(isAudioPlaying()).toBe(false);
    expect(isYouTubePlaying()).toBe(true);
    expect(store.getState().sourceKind).toBe('youtube-embed');
    expect(store.getState().currentSource?.id).toBe('yt_vid_1');
    // Track and queue preserved so manual resume can restore later
    expect(store.getState().currentTrack?.id).toBe('yt_abc');
    expect(store.getState().queueIds).toEqual(['yt_abc']);
    // Visual playback starts at 0 rather than inheriting audio position
    expect(store.getState().positionSeconds).toBe(0);
    expect(events).toEqual([
      'audio:attach:yt_abc',
      'audio:play',
      'audio:suspend',
      'audio:destroy',
      'yt:attach:yt_vid_1:user-action',
      'yt:play',
    ]);
  });

  it('stops YouTube video cleanly when switching back to Listen audio', async () => {
    const store = createTestStore();
    const { coordinator, isAudioPlaying, isYouTubePlaying } = makeCoordinatorWithAudioAndYouTube(store);

    await coordinator.selectSource(
      { kind: 'youtube-embed', id: 'vid1', videoId: 'vid1', title: 'V1' },
      { autoplay: true, origin: 'user-action' }
    );
    expect(isYouTubePlaying()).toBe(true);

    const track = { id: 't_listen', title: 'Song' } as never;
    await coordinator.selectTrack(track, [track], { autoplay: true, origin: 'user-action' });

    expect(isYouTubePlaying()).toBe(false);
    expect(isAudioPlaying()).toBe(true);
    expect(store.getState().sourceKind).toBe('audio');
    expect(events).toContain('yt:stop');
    expect(events).toContain('yt:destroy');
  });

  it('ignores deep-link attachment when same YouTube video is already attaching from user click', async () => {
    const store = createTestStore();
    const { coordinator } = makeCoordinatorWithAudioAndYouTube(store);

    const clickSelect = coordinator.selectSource(
      { kind: 'youtube-embed', id: 'vid1', videoId: 'vid1', title: 'V1' },
      { autoplay: true, origin: 'user-action' }
    );
    const effectSelect = coordinator.selectSource(
      { kind: 'youtube-embed', id: 'vid1', videoId: 'vid1', title: 'V1' },
      { autoplay: false, origin: 'deep-link' }
    );
    await Promise.all([clickSelect, effectSelect]);

    expect(events).toEqual(['yt:attach:vid1:user-action', 'yt:play']);
    expect(store.getState().status).toBe('playing');
  });

  it('does not leak stale seek or volume timers across stopped sessions', async () => {
    const store = createTestStore();
    const seekSpy = vi.fn();
    const c = createPlayerCoordinator(store);
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('video', () => ({
      kind: 'video',
      capabilities: {
        seek: true,
        volume: true,
        mute: true,
        queue: false,
        repeat: false,
        shuffle: false,
        sleepTimer: false,
      },
      attach: async () => undefined,
      play: async () => undefined,
      pause: () => undefined,
      stop: () => undefined,
      seek: seekSpy,
      destroy: () => undefined,
    }));

    await c.selectSource({ kind: 'video', id: 'v1', target: { title: 'V1', src: 'a.mp4' } });
    c.seek(25);
    expect(seekSpy).toHaveBeenCalledWith(25);
    c.stopPlayback();
    expect(store.getState().currentSource).toBeNull();
    expect(store.getState().positionSeconds).toBe(0);
  });
});
