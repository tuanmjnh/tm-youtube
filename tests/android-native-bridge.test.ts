import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AndroidWebMessagePort } from '@/modules/platform/androidNativeBridge';

const pauseForHandoff = vi.fn();
const playTrack = vi.fn(async () => undefined);
const resumeCurrentTrack = vi.fn(async () => undefined);
const stopIfCurrentTrack = vi.fn();
const seek = vi.fn();
const pause = vi.fn();
const play = vi.fn(async () => undefined);
const setVolume = vi.fn();
const setMuted = vi.fn();
const getCurrentTrackId = vi.fn((): string | undefined => undefined);

vi.mock('@/modules/music/playback/audioPlaybackService', () => ({
  audioPlaybackService: {
    pauseForHandoff,
    playTrack,
    resumeCurrentTrack,
    stopIfCurrentTrack,
    seek,
    pause,
    play,
    setVolume,
    setMuted,
    getCurrentTrackId,
  },
}));

function createMockPort(handler: (req: Record<string, unknown>) => Record<string, unknown> | null): {
  port: AndroidWebMessagePort;
  sent: Array<Record<string, unknown>>;
  emitFromNative: (payload: string, origin?: string) => void;
} {
  let listener: ((event: { data: string; origin?: string }) => void) | null = null;
  const sent: Array<Record<string, unknown>> = [];

  const port: AndroidWebMessagePort = {
    addEventListener(_type, cb) {
      listener = cb;
    },
    removeEventListener(_type, cb) {
      if (listener === cb) listener = null;
    },
    postMessage(raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      sent.push(parsed);
      const reply = handler(parsed);
      if (reply && listener) {
        queueMicrotask(() => {
          listener?.({ data: JSON.stringify(reply) });
        });
      }
    },
  };

  return {
    port,
    sent,
    emitFromNative(data: string, origin?: string) {
      listener?.({ data, origin });
    },
  };
}

describe('android native bridge and Media3 playback routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    androidNativeBridge.__setTransportForTest(null);
  });

  it('handshakes capabilities over WebMessage v1 and correlates requestId', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const mock = createMockPort((req) => ({
      protocolVersion: 1,
      requestId: req.requestId,
      ok: true,
      payload: {
        platform: 'android-native',
        nativePlayback: true,
        nativeCredentialVault: true,
        mediaSession: true,
        backgroundAudio: true,
        protocolVersion: 1,
        packageName: 'com.tmyoutube.companion',
      },
    }));

    androidNativeBridge.__setTransportForTest(mock.port);
    const caps = await androidNativeBridge.initialize();

    expect(caps.platform).toBe('android-native');
    expect(caps.nativePlayback).toBe(true);
    expect(caps.packageName).toBe('com.tmyoutube.companion');
    expect(mock.sent[0]?.type).toBe('GET_PLATFORM_CAPABILITIES');
  });

  it('ignores cross-origin bridge messages when origin differs from app origin', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const events: unknown[] = [];
    const mock = createMockPort(() => null);
    androidNativeBridge.__setTransportForTest(mock.port);
    const unsub = androidNativeBridge.subscribeEvent('NATIVE_PLAYBACK_STATE', (p) => events.push(p));

    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      value: { location: { origin: 'https://tm-youtube.vercel.app' } },
      configurable: true,
    });

    mock.emitFromNative(
      JSON.stringify({
        protocolVersion: 1,
        event: 'NATIVE_PLAYBACK_STATE',
        payload: { status: 'playing', activeItemId: 'pod_1' },
      }),
      'https://evil.example'
    );

    expect(events).toHaveLength(0);

    mock.emitFromNative(
      JSON.stringify({
        protocolVersion: 1,
        event: 'NATIVE_PLAYBACK_STATE',
        payload: { status: 'playing', activeItemId: 'pod_1' },
      }),
      'https://tm-youtube.vercel.app'
    );

    expect(events).toHaveLength(1);
    unsub();
    Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
  });

  it('denies YouTube, unknown-rights, and local OPFS tracks from Media3 while allowing HTTPS podcasts', async () => {
    const { toPlayableItem, canRouteToNativePlayback } = await import(
      '@/modules/player/domain/playableItem'
    );

    const nativeCaps = {
      platform: 'android-native' as const,
      nativePlayback: true,
      nativeCredentialVault: true,
      nativeCredentialUse: 'one-shot-js-memory' as const,
      mediaSession: true,
      backgroundAudio: true,
      protocolVersion: 1,
    };

    const ytTrack = toPlayableItem({
      id: 'trk_yt_abc123',
      title: 'Official YT',
      sourceType: 'direct-audio',
      sourceProviderId: 'youtube',
      url: 'https://www.youtube.com/watch?v=abc123',
      rights: 'unknown',
      createdAt: 1,
    });
    expect(ytTrack.sourceCategory).toBe('youtube-official');
    expect(canRouteToNativePlayback(ytTrack, nativeCaps)).toBe(false);

    const opfsTrack = toPlayableItem({
      id: 'trk_opfs_1',
      title: 'Offline File',
      sourceType: 'opfs-file',
      sourceProviderId: 'opfs-local',
      opfsKey: 'media/song.mp3',
      rights: 'user-owned',
      createdAt: 1,
    });
    expect(opfsTrack.sourceCategory).toBe('local');
    expect(canRouteToNativePlayback(opfsTrack, nativeCaps)).toBe(false);

    const podcastTrack = toPlayableItem({
      id: 'trk_pod_1',
      title: 'Tech Podcast #42',
      sourceType: 'podcast',
      sourceProviderId: 'rss-podcast',
      url: 'https://cdn.example.com/episodes/42.mp3',
      rights: 'publisher-provided',
      createdAt: 1,
    });
    expect(podcastTrack.sourceCategory).toBe('podcast');
    expect(canRouteToNativePlayback(podcastTrack, nativeCaps)).toBe(true);
    expect(
      canRouteToNativePlayback(podcastTrack, { ...nativeCaps, platform: 'web', nativePlayback: false })
    ).toBe(false);
  });

  it('pauses Web HTMLAudioElement before handing off permitted remote audio to Media3', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');

    const mock = createMockPort((req) => {
      if (req.type === 'GET_PLATFORM_CAPABILITIES') {
        return {
          protocolVersion: 1,
          requestId: req.requestId,
          ok: true,
          payload: {
            platform: 'android-native',
            nativePlayback: true,
            nativeCredentialVault: true,
            mediaSession: true,
            backgroundAudio: true,
            protocolVersion: 1,
          },
        };
      }
      return {
        protocolVersion: 1,
        requestId: req.requestId,
        ok: true,
        payload: {
          generation: 1,
          status: 'playing',
          activeItemId: 'trk_pod_99',
          queueIds: ['trk_pod_99'],
          queueIndex: 0,
          positionSeconds: 0,
          durationSeconds: 180,
          volume: 0.9,
          muted: false,
        },
      };
    });

    androidNativeBridge.__setTransportForTest(mock.port);
    await androidNativeBridge.initialize();

    const adapter = createDirectAudioAdapter();
    await adapter.attach(
      {} as HTMLElement,
      {
        kind: 'audio',
        id: 'trk_pod_99',
        track: {
          id: 'trk_pod_99',
          title: 'Permitted Stream',
          sourceType: 'podcast',
          sourceProviderId: 'rss-podcast',
          url: 'https://feeds.example.com/audio.mp3',
          rights: 'publisher-provided',
          createdAt: 1,
        },
      },
      () => undefined
    );

    await adapter.play();

    expect(pauseForHandoff).toHaveBeenCalledTimes(1);
    expect(playTrack).not.toHaveBeenCalled();
    expect(mock.sent.some((m) => m.type === 'PLAY_AUTHORIZED_MEDIA')).toBe(true);
  });

  it('reports nativeCredentialUse as a mechanism, not a loaded credential', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const mock = createMockPort((req) => ({
      protocolVersion: 1,
      requestId: req.requestId,
      ok: true,
      payload: {
        platform: 'android-native',
        nativePlayback: true,
        nativeCredentialVault: true,
        nativeCredentialUse: 'one-shot-js-memory',
        mediaSession: true,
        backgroundAudio: true,
        protocolVersion: 1,
      },
    }));
    androidNativeBridge.__setTransportForTest(mock.port);

    const caps = await androidNativeBridge.initialize();

    expect(caps.nativeCredentialUse).toBe('one-shot-js-memory');
    expect(JSON.stringify(caps)).not.toMatch(/jar|cookie/i);
  });

  it('defaults nativeCredentialUse to none for an older native payload', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const mock = createMockPort((req) => ({
      protocolVersion: 1,
      requestId: req.requestId,
      ok: true,
      payload: {
        platform: 'android-native',
        nativePlayback: true,
        nativeCredentialVault: true,
        mediaSession: true,
        backgroundAudio: true,
        protocolVersion: 1,
      },
    }));
    androidNativeBridge.__setTransportForTest(mock.port);

    const caps = await androidNativeBridge.initialize();

    expect(caps.nativeCredentialUse).toBe('none');
  });

  it('ignores an inbound message above the 4 MiB release limit', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const events: unknown[] = [];
    const mock = createMockPort(() => null);
    androidNativeBridge.__setTransportForTest(mock.port);
    androidNativeBridge.subscribeEvent('NATIVE_VAULT_STATUS_CHANGED', (p) => events.push(p));

    mock.emitFromNative(
      JSON.stringify({
        protocolVersion: 1,
        event: 'NATIVE_VAULT_STATUS_CHANGED',
        payload: { revision: 1, padding: 'x'.repeat(4 * 1024 * 1024) },
      })
    );

    expect(events).toHaveLength(0);
  });

  it('sends repeat/shuffle and skip commands through the bridge', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const mock = createMockPort((req) => ({
      protocolVersion: 1,
      requestId: req.requestId,
      ok: true,
      payload: {
        generation: 1,
        status: 'playing',
        activeItemId: 'trk_pod_1',
        queueIds: ['trk_pod_1'],
        queueIndex: 0,
        positionSeconds: 0,
        durationSeconds: 120,
        volume: 0.9,
        muted: false,
        repeatMode: 'all',
        shuffle: true,
      },
    }));
    androidNativeBridge.__setTransportForTest(mock.port);

    await androidNativeBridge.setNativePlaybackOptions({ repeatMode: 'all', shuffle: true });
    await androidNativeBridge.skipNativePlayback('previous', 2);

    const options = mock.sent.find((m) => m.type === 'SET_NATIVE_PLAYBACK_OPTIONS');
    expect(options?.payload).toEqual({ repeatMode: 'all', shuffle: true });
    const skip = mock.sent.find((m) => m.type === 'SKIP_NATIVE_PLAYBACK');
    expect(skip?.payload).toEqual({ direction: 'previous', generation: 2 });
  });

  it('maps repeat and shuffle from the native snapshot into the playback port', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { createAndroidNativePlaybackPort } = await import(
      '@/modules/player/ports/playbackPort'
    );
    const mock = createMockPort((req) => ({
      protocolVersion: 1,
      requestId: req.requestId,
      ok: true,
      payload: {
        generation: 4,
        status: 'playing',
        activeItemId: 'trk_pod_1',
        queueIds: ['trk_pod_1', 'trk_pod_2'],
        queueIndex: 0,
        positionSeconds: 5,
        durationSeconds: 120,
        volume: 0.5,
        muted: false,
        repeatMode: 'one',
        shuffle: true,
      },
    }));
    androidNativeBridge.__setTransportForTest(mock.port);

    const snapshot = await createAndroidNativePlaybackPort().getSnapshot();

    expect(snapshot.repeatMode).toBe('one');
    expect(snapshot.shuffle).toBe(true);
  });
});
