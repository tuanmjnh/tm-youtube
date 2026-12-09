import type { MediaCapabilities, PlaybackSource, PlaybackStatus } from './playbackSource';

export type AdapterEvent =
  | { type: 'status'; status: PlaybackStatus }
  | { type: 'progress'; positionSeconds: number; durationSeconds: number }
  | { type: 'error'; message: string };

export interface PlaybackAdapter {
  readonly kind: PlaybackSource['kind'];
  readonly capabilities: MediaCapabilities;
  attach(host: HTMLElement, source: PlaybackSource, emit: (e: AdapterEvent) => void): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  seek?(seconds: number): void;
  setVolume?(volume: number): void;
  setMuted?(muted: boolean): void;
  destroy(): void;
}
