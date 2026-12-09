import { create } from 'zustand';
import type { TrackRecord } from '@/storage/db/mediaDb';
import type { MediaCapabilities, PlaybackSource, PlaybackStatus } from '@/modules/player/domain/playbackSource';

export type { PlaybackStatus };

export type RepeatMode = 'off' | 'one' | 'all';

export interface PlayerStoreState {
  status: PlaybackStatus;
  currentTrack: TrackRecord | null;
  currentSource: PlaybackSource | null;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  queueIds: string[];
  originalQueueIds: string[];
  queueIndex: number;
  sleepTimerEndsAt: number | null;
  lastError: string | null;
  tracksById: Record<string, TrackRecord>;
  sourceKind: PlaybackSource['kind'] | null;
  capabilities: MediaCapabilities | null;

  setTracksMap: (tracks: TrackRecord[]) => void;
  patchState: (partial: Partial<PlayerStoreState>) => void;
}

export const usePlayerStore = create<PlayerStoreState>((set) => ({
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

  setTracksMap: (tracks) =>
    set(() => {
      const map: Record<string, TrackRecord> = {};
      for (const t of tracks) map[t.id] = t;
      return { tracksById: map };
    }),
  patchState: (partial) => set((state) => ({ ...state, ...partial })),
}));
