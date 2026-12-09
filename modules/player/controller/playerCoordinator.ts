import type { AdapterEvent, PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor, type PlaybackSource } from '@/modules/player/domain/playbackSource';
import { usePlayerStore, type PlayerStoreState } from '@/stores/player-store';

type StoreReader = { getState: () => PlayerStoreState };

export interface PlayerCoordinator {
  registerAdapterFactory(kind: PlaybackSource['kind'], factory: () => PlaybackAdapter): void;
  setHostElement(el: HTMLElement | null): void;
  selectSource(source: PlaybackSource): Promise<void>;
  stopPlayback(): void;
  togglePlayback(): Promise<void>;
  getActiveAdapter(): PlaybackAdapter | null;
  snapshot(): PlayerStoreState;
}

export function createPlayerCoordinator(store: StoreReader = usePlayerStore): PlayerCoordinator {
  let host: HTMLElement | null = null;
  let active: { adapter: PlaybackAdapter; source: PlaybackSource } | null = null;
  let pending: PlaybackSource | null = null;
  const factories = new Map<PlaybackSource['kind'], () => PlaybackAdapter>();

  const patch = (partial: Partial<PlayerStoreState>) => store.getState().patchState(partial);

  const emit = (event: AdapterEvent) => {
    switch (event.type) {
      case 'status':
        patch({ status: event.status, ...(event.status === 'playing' ? { lastError: null } : {}) });
        break;
      case 'progress':
        patch({ positionSeconds: event.positionSeconds, durationSeconds: event.durationSeconds });
        break;
      case 'error':
        patch({ status: 'error', lastError: event.message });
        break;
    }
  };

  const teardown = () => {
    if (!active) return;
    const previous = active;
    active = null;
    try {
      previous.adapter.stop();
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
        void api.selectSource(queued);
      }
    },

    async selectSource(source) {
      // A card click and the deep-link effect both select the same video; never attach twice.
      if (active && active.source.kind === source.kind && active.source.id === source.id) return;

      teardown();
      patch({
        sourceKind: source.kind,
        capabilities: capabilityFor(source.kind),
        status: 'loading',
        lastError: null,
      });

      const factory = factories.get(source.kind);
      if (!factory) {
        patch({ status: 'error', lastError: `No playback engine for ${source.kind}` });
        return;
      }
      if (!host) {
        pending = source;
        return;
      }
      pending = null;

      const adapter = factory();
      try {
        await adapter.attach(host, source, emit);
      } catch (error) {
        patch({ status: 'error', lastError: error instanceof Error ? error.message : String(error) });
        adapter.destroy();
        return;
      }

      active = { adapter, source };
      try {
        await adapter.play();
      } catch {
        patch({ status: 'blocked' });
      }
    },

    stopPlayback() {
      teardown();
      patch({ status: 'idle', sourceKind: null, capabilities: null, lastError: null });
    },

    async togglePlayback() {
      if (!active) return;
      const { status } = store.getState();
      if (status === 'playing' || status === 'buffering') {
        active.adapter.pause();
        patch({ status: 'paused' });
        return;
      }
      try {
        await active.adapter.play();
      } catch {
        patch({ status: 'blocked' });
      }
    },

    getActiveAdapter() {
      return active?.adapter ?? null;
    },

    snapshot() {
      return store.getState();
    },
  };

  return api;
}

export const playerCoordinator = createPlayerCoordinator();
