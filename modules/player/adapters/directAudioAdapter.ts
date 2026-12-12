import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor, type PlaybackSource } from '@/modules/player/domain/playbackSource';
import {
  canRouteToNativePlayback,
  toPlayableItem,
  type PlayableItem,
} from '@/modules/player/domain/playableItem';
import { createAndroidNativePlaybackPort, type PlaybackPort } from '@/modules/player/ports/playbackPort';
import { db, type TrackRecord } from '@/storage/db/mediaDb';
import { usePlayerStore } from '@/stores/player-store';

type AudioSource = Extract<PlaybackSource, { kind: 'audio' }>;

function syncNativeAudioStore(track: TrackRecord, queue?: TrackRecord[], resumePosition = false): void {
  const state = usePlayerStore.getState();
  if (resumePosition && state.currentTrack?.id === track.id) {
    return;
  }

  let queueIds = state.queueIds;
  let originalQueueIds = state.originalQueueIds;
  let queueIndex = queueIds.indexOf(track.id);

  if (queue && queue.length > 0) {
    originalQueueIds = queue.map((t) => t.id);
    // Media3 owns shuffled traversal, so the store keeps timeline order and never
    // simulates a second shuffle.
    queueIds = [...originalQueueIds];
    queueIndex = queueIds.indexOf(track.id);
    state.setTracksMap(queue);
  } else if (queueIndex === -1) {
    queueIds = [...queueIds, track.id];
    originalQueueIds = [...originalQueueIds, track.id];
    queueIndex = queueIds.length - 1;
    usePlayerStore.setState((s) => ({
      tracksById: { ...s.tracksById, [track.id]: track },
    }));
  }

  state.patchState({
    currentTrack: track,
    queueIds,
    originalQueueIds,
    queueIndex,
    positionSeconds: 0,
    durationSeconds: track.durationSeconds ?? 0,
    lastError: null,
  });

  if (typeof indexedDB !== 'undefined') {
    const now = Date.now();
    try {
      void db.tracks.update(track.id, { lastPlayedAt: now }).catch(() => undefined);
      void db.history
        .put({
          id: `hist_${track.id}`,
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          playedAt: now,
          positionSeconds: 0,
        })
        .catch(() => undefined);
    } catch {
      // Ignore missing IndexedDB environments cleanly.
    }
  }
}

/**
 * Bridges the coordinator to either:
 * - AndroidNativePlaybackPort (Media3 ExoPlayer) for permitted remote HTTP/HLS audio inside the APK
 * - WebPlaybackPort (existing singleton HTMLAudioElement service) for browser mode & OPFS/local files
 * Never creates a duplicate web <audio> element and enforces single-player handoff across both engines.
 */
export function createDirectAudioAdapter(): PlaybackAdapter {
  let source: AudioSource | null = null;
  let activeBackend: 'web' | 'android-native' = 'web';
  let nativePort: PlaybackPort | null = null;

  const ensureNativePort = (): PlaybackPort => {
    nativePort ??= createAndroidNativePlaybackPort();
    return nativePort;
  };

  return {
    kind: 'audio',
    capabilities: capabilityFor('audio'),

    async attach(_host, next) {
      if (next.kind !== 'audio') throw new Error('directAudioAdapter only handles audio sources.');
      source = next;

      const playable = toPlayableItem(next.track);
      const caps = androidNativeBridge.getCapabilities();
      activeBackend = canRouteToNativePlayback(playable, caps) ? 'android-native' : 'web';

      if (activeBackend === 'web' && caps.platform === 'android-native' && caps.nativePlayback) {
        // Switching to OPFS/local or web audio inside the APK: ensure Media3 stops first.
        await androidNativeBridge.pauseNativePlayback(0).catch(() => undefined);
      }
    },

    async play() {
      if (!source) throw new Error('Audio source is not attached.');

      if (activeBackend === 'android-native') {
        const playable = toPlayableItem(source.track);
        const rawQueue = source.queue ?? [];
        const playableQueue: PlayableItem[] = rawQueue
          .map(toPlayableItem)
          .filter((item) => item.allowedNativePlayback && item.allowedBackgroundPlayback);

        syncNativeAudioStore(source.track, source.queue, Boolean(source.resumePosition));
        await ensureNativePort().play(
          playable,
          playableQueue.length > 0 ? playableQueue : undefined,
          { resumePosition: source.resumePosition, autoplay: true }
        );
        return;
      }

      if (source.resumePosition) {
        await audioPlaybackService.resumeCurrentTrack();
        return;
      }
      await audioPlaybackService.playTrack(source.track, source.queue);
    },

    pause() {
      if (activeBackend === 'android-native') {
        void ensureNativePort().pause().catch(() => undefined);
        return;
      }
      audioPlaybackService.pause();
    },

    suspend() {
      if (activeBackend === 'android-native') {
        void ensureNativePort().pause().catch(() => undefined);
        return;
      }
      if (typeof audioPlaybackService.pauseForHandoff === 'function') {
        audioPlaybackService.pauseForHandoff();
      } else {
        audioPlaybackService.pause();
      }
    },

    stop() {
      if (activeBackend === 'android-native') {
        void ensureNativePort().stop().catch(() => undefined);
        return;
      }
      const activeId = audioPlaybackService.getCurrentTrackId() ?? source?.track.id;
      if (activeId) audioPlaybackService.stopIfCurrentTrack(activeId);
    },

    seek(seconds) {
      if (activeBackend === 'android-native') {
        void ensureNativePort().seek(seconds).catch(() => undefined);
        return;
      }
      audioPlaybackService.seek(seconds);
    },

    setVolume(volume) {
      if (activeBackend === 'android-native') {
        void ensureNativePort().setVolume(volume).catch(() => undefined);
        return;
      }
      audioPlaybackService.setVolume(volume);
    },

    setMuted(muted) {
      if (activeBackend === 'android-native') {
        void ensureNativePort().setMuted(muted).catch(() => undefined);
        return;
      }
      audioPlaybackService.setMuted(muted);
    },

    skipNext() {
      if (activeBackend === 'android-native') {
        return ensureNativePort().skipNext().catch(() => undefined);
      }
      return audioPlaybackService.nextTrack();
    },

    skipPrevious() {
      if (activeBackend === 'android-native') {
        return ensureNativePort().skipPrevious().catch(() => undefined);
      }
      return audioPlaybackService.previousTrack();
    },

    cycleRepeat() {
      if (activeBackend === 'android-native') {
        return ensureNativePort().cycleRepeat().catch(() => undefined);
      }
      audioPlaybackService.cycleRepeat();
    },

    toggleShuffle() {
      if (activeBackend === 'android-native') {
        return ensureNativePort().toggleShuffle().catch(() => undefined);
      }
      audioPlaybackService.toggleShuffle();
    },

    destroy() {
      source = null;
      activeBackend = 'web';
    },
  };
}
