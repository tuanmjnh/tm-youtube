import { beforeEach, describe, expect, it } from 'vitest';
import { create } from 'zustand';
import { createPlayerCoordinator } from '@/modules/player/controller/playerCoordinator';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import type { PlayerStoreState } from '@/stores/player-store';

function freshStore() {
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

function fakeAdapter(kind: 'audio' | 'video', log: string[]): PlaybackAdapter {
  return {
    kind,
    capabilities: {
      seek: true,
      volume: true,
      mute: true,
      queue: false,
      repeat: false,
      shuffle: false,
      sleepTimer: false,
    },
    attach: async () => {
      log.push(`${kind}:attach`);
    },
    play: async () => {
      log.push(`${kind}:play`);
    },
    pause: () => {
      log.push(`${kind}:pause`);
    },
    stop: () => {
      log.push(`${kind}:stop`);
    },
    destroy: () => {
      log.push(`${kind}:destroy`);
    },
  };
}

describe('player coordinator', () => {
  let log: string[];

  beforeEach(() => {
    log = [];
  });

  it('stops and destroys the previous adapter before starting the next', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));
    c.registerAdapterFactory('video', () => fakeAdapter('video', log));

    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });
    await c.selectSource({
      kind: 'video',
      id: 'v1',
      target: { title: 'x', src: 'https://example.com/a.mp4' },
    });

    expect(log).toEqual([
      'audio:attach',
      'audio:play',
      'audio:stop',
      'audio:destroy',
      'video:attach',
      'video:play',
    ]);
    expect(c.getActiveAdapter()?.kind).toBe('video');
  });

  it('reports blocked instead of playing when play() rejects', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => ({
      ...fakeAdapter('audio', log),
      play: async () => {
        throw new Error('NotAllowedError');
      },
    }));

    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });

    expect(c.snapshot().status).toBe('blocked');
  });

  it('has no adapter until something is selected', () => {
    const c = createPlayerCoordinator(freshStore());
    expect(c.getActiveAdapter()).toBeNull();
    expect(c.snapshot().status).toBe('idle');
  });

  it('does not restart the same source twice', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));
    const s = { kind: 'audio' as const, id: 'a1', track: {} as never };
    await c.selectSource(s);
    await c.selectSource(s);
    expect(log).toEqual(['audio:attach', 'audio:play']);
  });

  it('reports an error when no engine is registered for the kind', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);

    await c.selectSource({ kind: 'video', id: 'v1', target: { title: 'x', src: 'a.mp4' } });

    expect(c.snapshot().status).toBe('error');
    expect(c.snapshot().lastError).toMatch(/no playback engine/i);
  });

  it('clears the source and capabilities on stop', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));
    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });

    c.stopPlayback();

    expect(log).toEqual(['audio:attach', 'audio:play', 'audio:stop', 'audio:destroy']);
    expect(c.snapshot().sourceKind).toBeNull();
    expect(c.snapshot().capabilities).toBeNull();
    expect(c.snapshot().status).toBe('idle');
  });

  it('attaches a source selected before the host mounts', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));

    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });
    expect(log).toEqual([]);

    c.setHostElement({} as HTMLElement);
    await Promise.resolve();

    expect(log).toEqual(['audio:attach', 'audio:play']);
  });

  it('does not attach the same source twice while the first attach is in flight', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    c.registerAdapterFactory('audio', () => ({
      ...fakeAdapter('audio', log),
      attach: async () => {
        log.push('audio:attach');
        await gate;
      },
    }));

    const s = { kind: 'audio' as const, id: 'a1', track: {} as never };
    const first = c.selectSource(s);
    const second = c.selectSource(s);
    release();
    await Promise.all([first, second]);

    expect(log).toEqual(['audio:attach', 'audio:play']);
  });

  it('destroys an engine whose attach finishes after a newer select', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    c.registerAdapterFactory('audio', () => ({
      ...fakeAdapter('audio', log),
      attach: async () => {
        log.push('audio:attach');
        await gate;
      },
    }));
    c.registerAdapterFactory('video', () => fakeAdapter('video', log));

    const slow = c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });
    await c.selectSource({ kind: 'video', id: 'v1', target: { title: 'x', src: 'a.mp4' } });
    release();
    await slow;

    expect(log).toContain('audio:destroy');
    expect(c.getActiveAdapter()?.kind).toBe('video');
  });

  it('calls suspend instead of stop on handoff when adapter implements suspend', async () => {
    const store = freshStore();
    store.getState().patchState({
      currentTrack: { id: 'a1', title: 'Track 1' } as never,
      positionSeconds: 42,
    });
    const c = createPlayerCoordinator(store);
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => ({
      ...fakeAdapter('audio', log),
      suspend: () => {
        log.push('audio:suspend');
      },
    }));
    c.registerAdapterFactory('video', () => fakeAdapter('video', log));

    await c.selectTrack({ id: 'a1', title: 'Track 1' } as never, undefined, { resumePosition: true });
    expect(store.getState().positionSeconds).toBe(42);

    await c.selectSource({
      kind: 'video',
      id: 'v1',
      target: { title: 'Video', src: 'https://example.com/v.mp4' },
    });

    expect(log).toEqual([
      'audio:attach',
      'audio:play',
      'audio:suspend',
      'audio:destroy',
      'video:attach',
      'video:play',
    ]);
    expect(store.getState().sourceKind).toBe('video');
    expect(store.getState().positionSeconds).toBe(0);
    expect(store.getState().currentTrack?.id).toBe('a1');
  });

  it('reuses same-kind engine via updateSource without destroying it', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('video', () => ({
      ...fakeAdapter('video', log),
      updateSource: (source) => {
        log.push(`video:update:${source.id}`);
        return true;
      },
    }));

    await c.selectSource({
      kind: 'video',
      id: 'v1',
      target: { title: 'V1', src: 'https://example.com/1.mp4' },
    });
    await c.selectSource({
      kind: 'video',
      id: 'v2',
      target: { title: 'V2', src: 'https://example.com/2.mp4' },
    });

    expect(log).toEqual([
      'video:attach',
      'video:play',
      'video:update:v2',
      'video:play',
    ]);
  });

  it('attaches deep-link sources paused without calling play()', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('video', () => fakeAdapter('video', log));

    await c.selectSource(
      {
        kind: 'video',
        id: 'v1',
        target: { title: 'Deep link', src: 'https://example.com/1.mp4' },
      },
      { origin: 'deep-link', autoplay: false }
    );

    expect(log).toEqual(['video:attach']);
    expect(c.snapshot().status).toBe('paused');
  });

  it('upgrades an inflight deep-link attach to autoplay when user clicks Watch', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    c.registerAdapterFactory('video', () => ({
      ...fakeAdapter('video', log),
      attach: async () => {
        log.push('video:attach');
        await gate;
      },
    }));

    const source = {
      kind: 'video' as const,
      id: 'v1',
      target: { title: 'Deep link', src: 'https://example.com/1.mp4' },
    };

    const deepLinkAttach = c.selectSource(source, { origin: 'deep-link', autoplay: false });
    const userWatch = c.selectSource(source, { origin: 'user-action', autoplay: true });
    release();
    await Promise.all([deepLinkAttach, userWatch]);

    expect(log).toEqual(['video:attach', 'video:play']);
  });

  it('routes skip, repeat and shuffle through the active adapter', async () => {
    const c = createPlayerCoordinator(freshStore());
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => ({
      ...fakeAdapter('audio', log),
      skipNext: () => {
        log.push('audio:next');
      },
      skipPrevious: () => {
        log.push('audio:previous');
      },
      cycleRepeat: () => {
        log.push('audio:repeat');
      },
      toggleShuffle: () => {
        log.push('audio:shuffle');
      },
    }));

    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });
    c.skipNext();
    c.skipPrevious();
    c.cycleRepeat();
    c.toggleShuffle();

    expect(log).toEqual([
      'audio:attach',
      'audio:play',
      'audio:next',
      'audio:previous',
      'audio:repeat',
      'audio:shuffle',
    ]);
  });
});
