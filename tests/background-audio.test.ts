import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();

function installMediaSession(options?: { failActions?: MediaSessionAction[] }) {
  Object.defineProperty(globalThis.navigator, 'mediaSession', {
    configurable: true,
    value: {
      metadata: null,
      playbackState: 'none',
      setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
        if (options?.failActions?.includes(action)) throw new Error('unsupported');
        handlers.set(action, handler);
      },
      setPositionState: vi.fn(),
    },
  });
}

class FakeAudio {
  static instances: FakeAudio[] = [];
  src = '';
  currentTime = 0;
  duration = NaN;
  paused = true;
  volume = 1;
  muted = false;
  playbackRate = 1;
  preload = '';
  private listeners = new Map<string, Array<() => void>>();
  constructor() {
    FakeAudio.instances.push(this);
  }
  addEventListener(type: string, listener: () => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  removeAttribute() {
    this.src = '';
  }
  load() {
    return undefined;
  }
  async play() {
    this.paused = false;
  }
  pause() {
    this.paused = true;
  }
}

function setPositionStateMock() {
  return (globalThis.navigator.mediaSession as unknown as { setPositionState: ReturnType<typeof vi.fn> })
    .setPositionState;
}

describe('Media Session controller', () => {
  beforeEach(() => {
    handlers.clear();
    installMediaSession();
  });

  it('maps play to play and pause to pause, never a toggle', async () => {
    const { registerMediaSessionActions } = await import(
      '@/modules/music/playback/mediaSessionController'
    );
    const play = vi.fn();
    const pause = vi.fn();

    registerMediaSessionActions({
      play,
      pause,
      stop: vi.fn(),
      previous: vi.fn(),
      next: vi.fn(),
      seek: vi.fn(),
      getPosition: () => 0,
      getDuration: () => 0,
    });

    handlers.get('play')?.({ action: 'play' } as MediaSessionActionDetails);
    handlers.get('pause')?.({ action: 'pause' } as MediaSessionActionDetails);

    expect(play).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('keeps registering the remaining actions when one action is unsupported', async () => {
    installMediaSession({ failActions: ['seekto'] });
    const { registerMediaSessionActions } = await import(
      '@/modules/music/playback/mediaSessionController'
    );
    const next = vi.fn();

    registerMediaSessionActions({
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      previous: vi.fn(),
      next,
      seek: vi.fn(),
      getPosition: () => 0,
      getDuration: () => 0,
    });

    handlers.get('nexttrack')?.({ action: 'nexttrack' } as MediaSessionActionDetails);
    expect(next).toHaveBeenCalled();
    expect(handlers.has('seekto')).toBe(false);
  });

  it('drops invalid position state instead of throwing', async () => {
    const { updateMediaSessionPosition } = await import(
      '@/modules/music/playback/mediaSessionController'
    );
    updateMediaSessionPosition(() => -1, () => 100);
    updateMediaSessionPosition(() => 5, () => Number.NaN);
    expect(setPositionStateMock()).not.toHaveBeenCalled();

    updateMediaSessionPosition(() => 12, () => 100);
    expect(setPositionStateMock()).toHaveBeenCalledWith({
      duration: 100,
      position: 12,
      playbackRate: 1,
    });
  });
});

describe('background audio capabilities', () => {
  beforeEach(() => {
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('MediaMetadata', class {});
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports unsupported when the browser has no Media Session', async () => {
    delete (globalThis.navigator as unknown as Record<string, unknown>).mediaSession;
    const { getBackgroundAudioCapabilities } = await import(
      '@/modules/music/playback/backgroundAudioCapabilities'
    );
    const caps = getBackgroundAudioCapabilities();
    expect(caps.mediaSession).toBe(false);
    expect(caps.summary).toBe('unsupported');
  });

  it('records per-action support without claiming a guarantee', async () => {
    installMediaSession({ failActions: ['seekforward'] });
    const { getBackgroundAudioCapabilities } = await import(
      '@/modules/music/playback/backgroundAudioCapabilities'
    );
    const caps = getBackgroundAudioCapabilities();
    expect(caps.summary).toBe('full');
    expect(caps.actionHandlers.play).toBe(true);
    expect(caps.actionHandlers.seekforward).toBe(false);
    expect(caps.positionState).toBe(true);
  });
});

describe('audio service single element', () => {
  beforeEach(() => {
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      visibilityState: 'visible',
    });
    vi.stubGlobal('navigator', { userAgent: 'test', mediaSession: undefined });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates exactly one audio element across repeated init calls', async () => {
    const { audioPlaybackService } = await import(
      '@/modules/music/playback/audioPlaybackService'
    );
    audioPlaybackService.init();
    audioPlaybackService.init();
    expect(FakeAudio.instances).toHaveLength(1);
  });

  it('exposes the same element HLS attaches to', async () => {
    const { audioPlaybackService } = await import(
      '@/modules/music/playback/audioPlaybackService'
    );
    audioPlaybackService.init();
    expect(audioPlaybackService.getOrCreateAudioElement()).toBe(FakeAudio.instances[0]);
  });
});
