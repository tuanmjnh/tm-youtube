import type {
  MediaCapabilities,
  PlaybackSource,
  PlaybackStatus,
  SelectSourceOptions,
} from './playbackSource';

export type AdapterEvent =
  | { type: 'status'; status: PlaybackStatus }
  | { type: 'progress'; positionSeconds: number; durationSeconds: number }
  | { type: 'error'; message: string };

export interface PlaybackAdapter {
  readonly kind: PlaybackSource['kind'];
  readonly capabilities: MediaCapabilities;
  attach(
    host: HTMLElement,
    source: PlaybackSource,
    emit: (e: AdapterEvent) => void,
    options?: SelectSourceOptions
  ): Promise<void>;
  /** Reuse an already-attached engine when switching to a source of the same kind. */
  updateSource?(
    source: PlaybackSource,
    emit: (e: AdapterEvent) => void,
    options?: SelectSourceOptions
  ): Promise<boolean> | boolean;
  play(): Promise<void>;
  pause(): void;
  /** Pause playback for source handoff without clearing session/queue state. */
  suspend?(): void;
  stop(): void;
  seek?(seconds: number): void;
  setVolume?(volume: number): void;
  setMuted?(muted: boolean): void;
  destroy(): void;
}
