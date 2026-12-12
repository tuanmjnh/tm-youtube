import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import type { AdapterEvent, PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import {
  capabilityFor,
  type PlaybackSource,
  type SelectSourceOptions,
} from '@/modules/player/domain/playbackSource';
import type { TrackRecord } from '@/storage/db/mediaDb';
import { usePlayerStore, type PlayerStoreState } from '@/stores/player-store';
import { useUiStore } from '@/stores/ui-store';

type StoreReader = { getState: () => PlayerStoreState };

export type CoordinatorSelectOptions = SelectSourceOptions & {
  force?: boolean;
};

export interface PlayerCoordinator {
  registerAdapterFactory(kind: PlaybackSource['kind'], factory: () => PlaybackAdapter): void;
  setHostElement(el: HTMLElement | null): void;
  selectSource(source: PlaybackSource, options?: CoordinatorSelectOptions): Promise<void>;
  /** Entry point for library/downloads rows: the queue travels with the track. */
  selectTrack(
    track: TrackRecord,
    queue?: TrackRecord[],
    options?: CoordinatorSelectOptions
  ): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  /** Queue traversal always goes through the active engine, never the web service directly. */
  skipNext(): void;
  skipPrevious(): void;
  cycleRepeat(): void;
  toggleShuffle(): void;
  stopPlayback(options?: { clearSession?: boolean }): void;
  togglePlayback(): Promise<void>;
  getActiveAdapter(): PlaybackAdapter | null;
  /** Monotonic revision changed whenever a source is selected or playback is stopped. */
  getGeneration(): number;
  snapshot(): PlayerStoreState;
}

function shouldAutoplaySource(options?: SelectSourceOptions): boolean {
  if (!options) return true;
  if (options.autoplay === false) return false;
  if (options.origin === 'deep-link' || options.origin === 'restore') return false;
  return true;
}

function clearBrowserMediaSession(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  } catch {
    // Ignore read-only MediaSession environments
  }
}

export function createPlayerCoordinator(store: StoreReader = usePlayerStore): PlayerCoordinator {
  let host: HTMLElement | null = null;
  let active: { adapter: PlaybackAdapter; source: PlaybackSource } | null = null;
  let pending: { source: PlaybackSource; options?: CoordinatorSelectOptions } | null = null;
  // Guards the async window before `active` exists, so a doubled effect cannot attach twice.
  let inflight: { adapter: PlaybackAdapter; source: PlaybackSource } | null = null;
  let inflightAutoplay = false;
  // Bumped on every select/stop so a stale async attach or event cannot mutate a newer session.
  let generation = 0;
  const factories = new Map<PlaybackSource['kind'], () => PlaybackAdapter>();

  const patch = (partial: Partial<PlayerStoreState>) => store.getState().patchState(partial);

  const createScopedEmit = (myGeneration: number) => (event: AdapterEvent) => {
    if (myGeneration !== generation) return;
    switch (event.type) {
      case 'status':
        patch({
          status: event.status,
          ...(event.status === 'playing' ? { lastError: null } : {}),
        });
        break;
      case 'progress':
        patch({ positionSeconds: event.positionSeconds, durationSeconds: event.durationSeconds });
        break;
      case 'error':
        patch({ status: 'error', lastError: event.message });
        break;
    }
  };

  const syncVisualMediaSession = (source: PlaybackSource) => {
    if (source.kind === 'audio') return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const title = source.kind === 'youtube-embed' ? source.title : source.target.title;
      const artist =
        source.kind === 'youtube-embed' ? source.channelTitle || 'YouTube' : 'Local Video';
      const artworkUrl = source.kind === 'youtube-embed' ? source.thumbnailUrl : undefined;
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist,
          artwork: artworkUrl ? [{ src: artworkUrl, sizes: '480x360', type: 'image/jpeg' }] : [],
        });
      }
      navigator.mediaSession.setActionHandler('play', () => void api.play());
      navigator.mediaSession.setActionHandler('pause', () => api.pause());
      navigator.mediaSession.setActionHandler('stop', () => api.stopPlayback());
    } catch {
      // Ignore restricted MediaSession environments
    }
  };

  const teardown = (reason: 'handoff' | 'stop') => {
    if (inflight) {
      const stale = inflight;
      inflight = null;
      inflightAutoplay = false;
      try {
        stale.adapter.destroy();
      } catch {
        // Already torn down by its own error path.
      }
    }
    if (!active) return;
    const previous = active;
    active = null;
    try {
      if (reason === 'handoff' && typeof previous.adapter.suspend === 'function') {
        previous.adapter.suspend();
      } else {
        previous.adapter.stop();
      }
    } finally {
      previous.adapter.destroy();
    }
  };

  const api: PlayerCoordinator = {
    registerAdapterFactory(kind, factory) {
      factories.set(kind, factory);
    },

    setHostElement(el) {
      host = el;
      // A card click can land before the shell finishes mounting the host.
      if (el && pending) {
        const queued = pending;
        pending = null;
        void api.selectSource(queued.source, queued.options);
      }
    },

    async selectSource(source, options) {
      if (store === usePlayerStore && useUiStore.getState().videoModalTarget) {
        useUiStore.getState().closeVideoModal();
      }
      const sameActive =
        active && active.source.kind === source.kind && active.source.id === source.id;
      if (sameActive && !options?.force) {
        if (options?.origin === 'user-action' && shouldAutoplaySource(options)) {
          const { status } = store.getState();
          if (status === 'paused' || status === 'blocked' || status === 'ended') {
            await api.play();
          }
        }
        return;
      }
      if (
        !options?.force &&
        inflight &&
        inflight.source.kind === source.kind &&
        inflight.source.id === source.id
      ) {
        if (options?.origin === 'user-action' && shouldAutoplaySource(options)) {
          inflightAutoplay = true;
        }
        return;
      }

      const wantAutoplay = shouldAutoplaySource(options);
      const keepAudioPosition = source.kind === 'audio' && Boolean(source.resumePosition);

      // Reuse already-attached engine of the same kind when it supports source switching.
      if (
        active &&
        active.source.kind === source.kind &&
        typeof active.adapter.updateSource === 'function'
      ) {
        const myGeneration = ++generation;
        const emit = createScopedEmit(myGeneration);
        patch({
          currentSource: source,
          sourceKind: source.kind,
          capabilities: capabilityFor(source.kind),
          status: wantAutoplay ? 'loading' : 'paused',
          lastError: null,
          ...(keepAudioPosition ? {} : { positionSeconds: 0, durationSeconds: 0 }),
        });

        try {
          const reused = await active.adapter.updateSource(source, emit, options);
          if (myGeneration !== generation) return;
          if (reused) {
            active = { adapter: active.adapter, source };
            syncVisualMediaSession(source);
            if (!wantAutoplay) {
              patch({ status: 'paused' });
              return;
            }
            try {
              await active.adapter.play();
            } catch {
              if (myGeneration === generation) patch({ status: 'blocked' });
            }
            return;
          }
        } catch (error) {
          if (myGeneration !== generation) return;
          teardown('handoff');
          patch({
            status: 'error',
            lastError: error instanceof Error ? error.message : String(error),
          });
          return;
        }
      }

      teardown('handoff');
      const myGeneration = ++generation;
      const emit = createScopedEmit(myGeneration);

      patch({
        currentSource: source,
        sourceKind: source.kind,
        capabilities: capabilityFor(source.kind),
        status: wantAutoplay ? 'loading' : 'paused',
        lastError: null,
        ...(keepAudioPosition ? {} : { positionSeconds: 0, durationSeconds: 0 }),
      });

      const factory = factories.get(source.kind);
      if (!factory) {
        patch({ status: 'error', lastError: `No playback engine for ${source.kind}` });
        return;
      }
      if (!host) {
        pending = { source, options };
        return;
      }
      pending = null;

      const adapter = factory();
      inflight = { adapter, source };
      inflightAutoplay = wantAutoplay;
      try {
        await adapter.attach(host, source, emit, options);
      } catch (error) {
        if (myGeneration !== generation) {
          adapter.destroy();
          return;
        }
        inflight = null;
        inflightAutoplay = false;
        patch({ status: 'error', lastError: error instanceof Error ? error.message : String(error) });
        adapter.destroy();
        return;
      }
      if (myGeneration !== generation) {
        adapter.destroy();
        return;
      }
      const shouldPlayOnReady = wantAutoplay || inflightAutoplay;
      inflight = null;
      inflightAutoplay = false;

      active = { adapter, source };
      syncVisualMediaSession(source);

      if (!shouldPlayOnReady) {
        patch({ status: 'paused' });
        return;
      }

      try {
        await adapter.play();
      } catch {
        if (myGeneration === generation) {
          patch({ status: 'blocked' });
        }
      }
    },

    selectTrack(track, queue, options) {
      return api.selectSource(
        {
          kind: 'audio',
          id: track.id,
          track,
          queue,
          resumePosition: options?.resumePosition,
        },
        options
      );
    },

    async play() {
      if (store === usePlayerStore && useUiStore.getState().videoModalTarget) {
        useUiStore.getState().closeVideoModal();
      }
      if (!active) {
        const track = store.getState().currentTrack;
        if (track) {
          await api.selectSource(
            { kind: 'audio', id: track.id, track, resumePosition: true },
            { autoplay: true, origin: 'user-action', resumePosition: true }
          );
        }
        return;
      }
      try {
        await active.adapter.play();
      } catch {
        patch({ status: 'blocked' });
      }
    },

    pause() {
      if (!active) return;
      active.adapter.pause();
      patch({ status: 'paused' });
    },

    seek(seconds) {
      if (!Number.isFinite(seconds)) return;
      const clamped = Math.max(0, seconds);
      if (active?.adapter.seek) {
        active.adapter.seek(clamped);
      }
      patch({ positionSeconds: clamped });
    },

    setVolume(volume) {
      if (!Number.isFinite(volume)) return;
      const clamped = Math.max(0, Math.min(1, volume));
      if (active?.adapter.setVolume) {
        active.adapter.setVolume(clamped);
      }
      patch({ volume: clamped, muted: clamped === 0 });
    },

    setMuted(muted) {
      if (active?.adapter.setMuted) {
        active.adapter.setMuted(muted);
      }
      patch({ muted });
    },

    skipNext() {
      if (active?.adapter.skipNext) {
        void active.adapter.skipNext();
        return;
      }
      if (store.getState().sourceKind === 'audio') void audioPlaybackService.nextTrack();
    },

    skipPrevious() {
      if (active?.adapter.skipPrevious) {
        void active.adapter.skipPrevious();
        return;
      }
      if (store.getState().sourceKind === 'audio') void audioPlaybackService.previousTrack();
    },

    cycleRepeat() {
      if (active?.adapter.cycleRepeat) {
        void active.adapter.cycleRepeat();
        return;
      }
      if (store.getState().sourceKind === 'audio') audioPlaybackService.cycleRepeat();
    },

    toggleShuffle() {
      if (active?.adapter.toggleShuffle) {
        void active.adapter.toggleShuffle();
        return;
      }
      if (store.getState().sourceKind === 'audio') audioPlaybackService.toggleShuffle();
    },

    stopPlayback(options) {
      const prevKind = active?.source.kind ?? store.getState().sourceKind;
      generation += 1;
      pending = null;
      teardown('stop');
      if (prevKind !== 'audio' || options?.clearSession) {
        clearBrowserMediaSession();
      }
      patch({
        status: 'idle',
        currentSource: null,
        sourceKind: null,
        capabilities: null,
        lastError: null,
        positionSeconds: 0,
        durationSeconds: 0,
        ...(options?.clearSession ? { currentTrack: null } : {}),
      });
    },

    async togglePlayback() {
      if (!active) {
        const track = store.getState().currentTrack;
        if (track) {
          await api.play();
        }
        return;
      }
      const { status } = store.getState();
      if (status === 'playing' || status === 'buffering') {
        api.pause();
        return;
      }
      await api.play();
    },

    getActiveAdapter() {
      return active?.adapter ?? null;
    },

    getGeneration() {
      return generation;
    },

    snapshot() {
      return store.getState();
    },
  };

  return api;
}

export const playerCoordinator = createPlayerCoordinator();
