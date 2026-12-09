import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor, type PlaybackSource } from '@/modules/player/domain/playbackSource';
import { usePlayerStore } from '@/stores/player-store';

type AudioSource = Extract<PlaybackSource, { kind: 'audio' }>;

/**
 * Bridges the coordinator to the existing singleton service.
 * The service owns its <audio> element and writes the same store fields from real media
 * events, so attach() is a no-op and we never fake a status here.
 */
export function createDirectAudioAdapter(): PlaybackAdapter {
  let source: AudioSource | null = null;

  return {
    kind: 'audio',
    capabilities: capabilityFor('audio'),

    async attach(_host, next) {
      if (next.kind !== 'audio') throw new Error('directAudioAdapter only handles audio sources.');
      source = next;
    },

    async play() {
      if (!source) throw new Error('Audio source is not attached.');
      await audioPlaybackService.playTrack(source.track);
    },

    pause() {
      const { status } = usePlayerStore.getState();
      if (status === 'playing' || status === 'buffering') void audioPlaybackService.togglePlayPause();
    },

    stop() {
      if (source) audioPlaybackService.stopIfCurrentTrack(source.track.id);
    },

    seek(seconds) {
      audioPlaybackService.seek(seconds);
    },

    setVolume(volume) {
      audioPlaybackService.setVolume(volume);
    },

    setMuted(muted) {
      if (usePlayerStore.getState().muted !== muted) audioPlaybackService.toggleMute();
    },

    // The service is a singleton that outlives this adapter.
    destroy() {
      source = null;
    },
  };
}
