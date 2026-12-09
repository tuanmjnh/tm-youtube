import { describe, expect, it } from 'vitest';
import { capabilityFor } from '@/modules/player/domain/playbackSource';

describe('Playback capabilities per source kind', () => {
  it('gives YouTube the official player surface only, no queue or repeat', () => {
    expect(capabilityFor('youtube-embed')).toEqual({
      seek: true,
      volume: true,
      mute: true,
      queue: false,
      repeat: false,
      shuffle: false,
      sleepTimer: false,
    });
  });

  it('gives audio the full local engine', () => {
    expect(capabilityFor('audio')).toEqual({
      seek: true,
      volume: true,
      mute: true,
      queue: true,
      repeat: true,
      shuffle: true,
      sleepTimer: true,
    });
  });

  it('gives video no queue, repeat, shuffle or sleep timer', () => {
    expect(capabilityFor('video')).toEqual({
      seek: true,
      volume: true,
      mute: true,
      queue: false,
      repeat: false,
      shuffle: false,
      sleepTimer: false,
    });
  });
});
