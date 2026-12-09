import { beforeEach, describe, expect, it } from 'vitest';
import { create } from 'zustand';
import { createPlayerCoordinator } from '@/modules/player/controller/playerCoordinator';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import type { PlayerStoreState } from '@/stores/player-store';

function freshStore() {
  return create<PlayerStoreState>((set) => ({
    status: 'idle',
    currentTrack: null,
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
});
