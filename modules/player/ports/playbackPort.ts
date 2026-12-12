import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import type {
  NativePlaybackStateSnapshot,
  NativeRepeatMode,
  PlatformCapabilities,
} from '@/modules/platform/platformTypes';
import { canRouteToNativePlayback, type PlayableItem } from '@/modules/player/domain/playableItem';
import type { PlaybackStatus, SelectSourceOptions } from '@/modules/player/domain/playbackSource';
import type { TrackRecord } from '@/storage/db/mediaDb';
import { usePlayerStore } from '@/stores/player-store';

export interface PlaybackSnapshot {
  backend: 'web' | 'android-native';
  status: PlaybackStatus;
  activeItemId: string | null;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  repeatMode: NativeRepeatMode;
  shuffle: boolean;
  generation: number;
  lastError: string | null;
}

export interface PlaybackPort {
  readonly backend: 'web' | 'android-native';
  play(item: PlayableItem, queue?: PlayableItem[], options?: SelectSourceOptions): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setQueue(items: PlayableItem[], startIndex: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  skipNext(): Promise<void>;
  skipPrevious(): Promise<void>;
  cycleRepeat(): Promise<void>;
  toggleShuffle(): Promise<void>;
  getSnapshot(): Promise<PlaybackSnapshot>;
  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void;
}

function mapNativeSnapshot(snap: NativePlaybackStateSnapshot): PlaybackSnapshot {
  return {
    backend: 'android-native',
    status: snap.status,
    activeItemId: snap.activeItemId,
    positionSeconds: snap.positionSeconds,
    durationSeconds: snap.durationSeconds,
    volume: snap.volume,
    muted: snap.muted,
    repeatMode: snap.repeatMode ?? 'off',
    shuffle: Boolean(snap.shuffle),
    generation: snap.generation,
    lastError: snap.errorMessage ?? null,
  };
}

const REPEAT_ORDER: NativeRepeatMode[] = ['off', 'all', 'one'];

function nextRepeatMode(current: NativeRepeatMode): NativeRepeatMode {
  return REPEAT_ORDER[(REPEAT_ORDER.indexOf(current) + 1) % REPEAT_ORDER.length];
}

/** Saved web preferences are pushed to Media3 before a new native session starts. */
function savedPlaybackOptions(): { repeatMode: NativeRepeatMode; shuffle: boolean } {
  const state = usePlayerStore.getState();
  return { repeatMode: state.repeat, shuffle: state.shuffle };
}

export function createAndroidNativePlaybackPort(): PlaybackPort {
  let currentGeneration = 0;

  return {
    backend: 'android-native',

    async play(item, queue, options) {
      if (!canRouteToNativePlayback(item, androidNativeBridge.getCapabilities())) {
        throw new Error('PERMISSION_DENIED: Item cannot be routed to native background Media3.');
      }

      // Single-player invariant: stop/pause any active web HTMLAudioElement before starting Media3.
      audioPlaybackService.pauseForHandoff?.();

      currentGeneration += 1;
      // Media3 owns traversal: push the saved repeat/shuffle before any prepare().
      await androidNativeBridge.setNativePlaybackOptions(savedPlaybackOptions()).catch(() => undefined);
      if (queue && queue.length > 0) {
        const startIdx = Math.max(
          0,
          queue.findIndex((q) => q.id === item.id)
        );
        await androidNativeBridge.setNativeQueue(queue, startIdx, currentGeneration, item.id);
      }

      if (options?.autoplay === false) {
        return;
      }

      if (options?.resumePosition) {
        const currentSnap = await androidNativeBridge.getNativePlaybackState().catch(() => null);
        if (currentSnap && currentSnap.activeItemId === item.id && currentSnap.status !== 'idle') {
          await androidNativeBridge.resumeNativePlayback(currentGeneration);
          return;
        }
        const savedPos = Math.max(0, usePlayerStore.getState().positionSeconds || 0);
        await androidNativeBridge.playAuthorizedMedia(item, savedPos, currentGeneration);
        return;
      }

      await androidNativeBridge.playAuthorizedMedia(item, 0, currentGeneration);
    },

    async pause() {
      await androidNativeBridge.pauseNativePlayback(currentGeneration);
    },

    async resume() {
      // Ensure web audio stays quiet before resuming native playback.
      audioPlaybackService.pauseForHandoff();
      await androidNativeBridge.resumeNativePlayback(currentGeneration);
    },

    async stop() {
      currentGeneration += 1;
      await androidNativeBridge.stopNativePlayback(currentGeneration).catch(() => undefined);
    },

    async seek(seconds) {
      await androidNativeBridge.seekNativePlayback(seconds, currentGeneration);
    },

    async setQueue(items, startIndex) {
      await androidNativeBridge.setNativeQueue(items, startIndex, currentGeneration);
    },

    async setVolume(volume) {
      await androidNativeBridge.setNativeVolume(volume, volume === 0);
    },

    async setMuted(muted) {
      const snap = await androidNativeBridge.getNativePlaybackState().catch(() => null);
      await androidNativeBridge.setNativeVolume(snap?.volume ?? 0.9, muted);
    },

    async skipNext() {
      await androidNativeBridge.skipNativePlayback('next', currentGeneration);
    },

    async skipPrevious() {
      await androidNativeBridge.skipNativePlayback('previous', currentGeneration);
    },

    async cycleRepeat() {
      const state = usePlayerStore.getState();
      const repeatMode = nextRepeatMode(state.repeat);
      usePlayerStore.getState().patchState({ repeat: repeatMode });
      await androidNativeBridge.setNativePlaybackOptions({ repeatMode });
    },

    async toggleShuffle() {
      const state = usePlayerStore.getState();
      const shuffle = !state.shuffle;
      usePlayerStore.getState().patchState({ shuffle });
      // The store keeps timeline order; Media3 decides the shuffled traversal.
      await androidNativeBridge.setNativePlaybackOptions({ shuffle });
    },

    async getSnapshot() {
      const snap = await androidNativeBridge.getNativePlaybackState();
      currentGeneration = Math.max(currentGeneration, snap.generation);
      return mapNativeSnapshot(snap);
    },

    subscribe(listener) {
      return androidNativeBridge.subscribeEvent<NativePlaybackStateSnapshot>(
        'NATIVE_PLAYBACK_STATE',
        (raw) => {
          currentGeneration = Math.max(currentGeneration, raw.generation);
          listener(mapNativeSnapshot(raw));
        }
      );
    },
  };
}

export function createWebPlaybackPort(tracksLookup?: (id: string) => TrackRecord | undefined): PlaybackPort {
  return {
    backend: 'web',

    async play(item, queue, options) {
      const resolved = tracksLookup?.(item.id);
      if (!resolved) {
        throw new Error(`Track "${item.id}" unavailable for WebPlaybackPort.`);
      }
      const resolvedQueue = queue
        ?.map((q) => tracksLookup?.(q.id))
        .filter((t): t is TrackRecord => Boolean(t));

      if (options?.resumePosition) {
        await audioPlaybackService.resumeCurrentTrack();
        return;
      }
      await audioPlaybackService.playTrack(resolved, resolvedQueue);
    },

    async pause() {
      audioPlaybackService.pause();
    },

    async resume() {
      await audioPlaybackService.play();
    },

    async stop() {
      const activeId = audioPlaybackService.getCurrentTrackId();
      if (activeId) {
        audioPlaybackService.stopIfCurrentTrack(activeId);
      }
    },

    async seek(seconds) {
      audioPlaybackService.seek(seconds);
    },

    async setQueue(items) {
      for (const item of items) {
        const track = tracksLookup?.(item.id);
        if (track) audioPlaybackService.addToQueue(track);
      }
    },

    async setVolume(volume) {
      audioPlaybackService.setVolume(volume);
    },

    async setMuted(muted) {
      audioPlaybackService.setMuted(muted);
    },

    async skipNext() {
      await audioPlaybackService.nextTrack();
    },

    async skipPrevious() {
      await audioPlaybackService.previousTrack();
    },

    async cycleRepeat() {
      audioPlaybackService.cycleRepeat();
    },

    async toggleShuffle() {
      audioPlaybackService.toggleShuffle();
    },

    async getSnapshot() {
      const state = usePlayerStore.getState();
      return {
        backend: 'web',
        status: audioPlaybackService.getCurrentTrackId() ? 'paused' : 'idle',
        activeItemId: audioPlaybackService.getCurrentTrackId() ?? null,
        positionSeconds: 0,
        durationSeconds: 0,
        volume: state.volume,
        muted: state.muted,
        repeatMode: state.repeat,
        shuffle: state.shuffle,
        generation: 0,
        lastError: null,
      };
    },

    subscribe() {
      return () => undefined;
    },
  };
}

export function selectBackendForItem(
  item: PlayableItem,
  caps: PlatformCapabilities
): 'android-native' | 'web' {
  return canRouteToNativePlayback(item, caps) ? 'android-native' : 'web';
}
