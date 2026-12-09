import type { TrackRecord } from '@/storage/db/mediaDb';
import type { StandaloneVideoTarget } from '@/modules/video/components/standalone-video-modal';

export type PlaybackStatus =
  | 'idle'
  | 'loading'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'blocked'
  | 'error';

export type PlaybackSource =
  | {
      kind: 'youtube-embed';
      id: string;
      videoId: string;
      title: string;
      thumbnailUrl?: string;
      channelTitle?: string;
      madeForKids?: boolean;
    }
  | { kind: 'audio'; id: string; track: TrackRecord; queue?: TrackRecord[] }
  | { kind: 'video'; id: string; target: StandaloneVideoTarget };

export interface MediaCapabilities {
  seek: boolean;
  volume: boolean;
  mute: boolean;
  queue: boolean;
  repeat: boolean;
  shuffle: boolean;
  sleepTimer: boolean;
}

export function capabilityFor(kind: PlaybackSource['kind']): MediaCapabilities {
  const local = kind === 'audio';
  return {
    seek: true,
    volume: true,
    mute: true,
    queue: local,
    repeat: local,
    shuffle: local,
    sleepTimer: local,
  };
}
