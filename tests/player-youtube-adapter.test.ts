import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterEvent } from '@/modules/player/domain/playbackAdapter';

const loadYouTubeIframeApiMock = vi.fn();

vi.mock('@/modules/player/adapters/youtubeApiLoader', () => ({
  loadYouTubeIframeApi: loadYouTubeIframeApiMock,
}));

function installMinimalDom() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const createEl = (tag: string) => {
    const children: unknown[] = [];
    return {
      tagName: tag.toUpperCase(),
      className: '',
      children,
      appendChild(child: unknown) {
        children.push(child);
        return child;
      },
      remove() {
        // no-op
      },
    };
  };
  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    createElement: createEl,
  };
  (globalThis as Record<string, unknown>).window = {
    location: { origin: 'http://localhost:3000' },
  };
  return () => {
    (globalThis as Record<string, unknown>).document = prevDoc;
    (globalThis as Record<string, unknown>).window = prevWin;
  };
}

describe('YouTube adapter mapping & lifecycle', () => {
  let restoreDom: () => void;

  beforeEach(() => {
    restoreDom = installMinimalDom();
    vi.clearAllMocks();
  });

  afterEach(() => {
    restoreDom();
  });

  it('maps the official player states to our status union', async () => {
    const { mapPlayerState } = await import('@/modules/player/adapters/youtubeIframeAdapter');
    expect(mapPlayerState(-1)).toBe('loading');
    expect(mapPlayerState(0)).toBe('ended');
    expect(mapPlayerState(1)).toBe('playing');
    expect(mapPlayerState(2)).toBe('paused');
    expect(mapPlayerState(3)).toBe('buffering');
    expect(mapPlayerState(5)).toBe('loading');
  });

  it('uses the official embed origin, and the privacy-enhanced one for kids', async () => {
    const { youtubeEmbedOrigin } = await import('@/modules/player/adapters/youtubeIframeAdapter');
    expect(youtubeEmbedOrigin()).toBe('https://www.youtube.com');
    expect(youtubeEmbedOrigin(true)).toBe('https://www.youtube-nocookie.com');
  });

  it('awaits onReady before attach() resolves and play() invokes playVideo()', async () => {
    let capturedOpts: Record<string, unknown> | undefined;
    const playVideo = vi.fn();
    const setVolume = vi.fn();
    const unMute = vi.fn();
    const playerMock = {
      playVideo,
      pauseVideo: vi.fn(),
      loadVideoById: vi.fn(),
      cueVideoById: vi.fn(),
      seekTo: vi.fn(),
      setVolume,
      mute: vi.fn(),
      unMute,
      getCurrentTime: () => 0,
      getDuration: () => 120,
      destroy: vi.fn(),
    };

    loadYouTubeIframeApiMock.mockResolvedValue({
      Player: function MockPlayer(_el: unknown, opts: Record<string, unknown>) {
        capturedOpts = opts;
        queueMicrotask(() => {
          const events = opts.events as { onReady?: (e: { target: typeof playerMock }) => void };
          events.onReady?.({ target: playerMock });
        });
        return playerMock;
      },
    });

    const { createYouTubeIframeAdapter } = await import(
      '@/modules/player/adapters/youtubeIframeAdapter'
    );
    const adapter = createYouTubeIframeAdapter();
    const emitted: AdapterEvent[] = [];

    await adapter.attach(
      { appendChild: vi.fn() } as unknown as HTMLElement,
      { kind: 'youtube-embed', id: 'v1', videoId: 'v1', title: 'Test' },
      (e) => emitted.push(e),
      { autoplay: true, origin: 'user-action' }
    );

    expect((capturedOpts?.playerVars as Record<string, unknown>)?.autoplay).toBe(1);
    expect(setVolume).toHaveBeenCalled();
    expect(emitted).toContainEqual({ type: 'progress', positionSeconds: 0, durationSeconds: 120 });

    await adapter.play();
    expect(playVideo).toHaveBeenCalledTimes(1);

    const events = capturedOpts?.events as { onAutoplayBlocked?: () => void };
    events.onAutoplayBlocked?.();
    expect(emitted).toContainEqual({ type: 'status', status: 'blocked' });

    adapter.destroy();
  });

  it('reuses single iframe via loadVideoById when origin stays the same and recreates when madeForKids changes', async () => {
    const loadVideoById = vi.fn();
    const playerMock = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      loadVideoById,
      cueVideoById: vi.fn(),
      seekTo: vi.fn(),
      setVolume: vi.fn(),
      mute: vi.fn(),
      unMute: vi.fn(),
      destroy: vi.fn(),
    };

    loadYouTubeIframeApiMock.mockResolvedValue({
      Player: function MockPlayer(_el: unknown, opts: Record<string, unknown>) {
        queueMicrotask(() => {
          const events = opts.events as { onReady?: (e: { target: typeof playerMock }) => void };
          events.onReady?.({ target: playerMock });
        });
        return playerMock;
      },
    });

    const { createYouTubeIframeAdapter } = await import(
      '@/modules/player/adapters/youtubeIframeAdapter'
    );
    const adapter = createYouTubeIframeAdapter();
    await adapter.attach(
      { appendChild: vi.fn() } as unknown as HTMLElement,
      { kind: 'youtube-embed', id: 'v1', videoId: 'v1', title: 'V1', madeForKids: false },
      () => undefined,
      { autoplay: true, origin: 'user-action' }
    );

    const reused = await adapter.updateSource?.(
      { kind: 'youtube-embed', id: 'v2', videoId: 'v2', title: 'V2', madeForKids: false },
      () => undefined,
      { autoplay: true, origin: 'user-action' }
    );
    expect(reused).toBe(true);
    expect(loadVideoById).toHaveBeenCalledWith('v2');

    const kidsSwitch = await adapter.updateSource?.(
      { kind: 'youtube-embed', id: 'v3', videoId: 'v3', title: 'V3', madeForKids: true },
      () => undefined,
      { autoplay: true, origin: 'user-action' }
    );
    expect(kidsSwitch).toBe(false);
    adapter.destroy();
  });
});
