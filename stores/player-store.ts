import { create } from 'zustand';
import type { TrackRecord } from '@/storage/db/mediaDb';

export type PlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';

export type RepeatMode = 'off' | 'one' | 'all';

export interface PlayerStoreState {
  status: PlaybackStatus;
  currentTrack: TrackRecord | null;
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

  setTracksMap: (tracks: TrackRecord[]) => void;
  patchState: (partial: Partial<PlayerStoreState>) => void;
}

export const usePlayerStore = create<PlayerStoreState>((set) => ({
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

  setTracksMap: (tracks) =>
    set(() => {
      const map: Record<string, TrackRecord> = {};
      for (const t of tracks) map[t.id] = t;
      return { tracksById: map };
    }),
  patchState: (partial) => set((state) => ({ ...state, ...partial })),
}));
