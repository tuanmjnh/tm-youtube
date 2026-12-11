import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor, type PlaybackSource } from '@/modules/player/domain/playbackSource';

type AudioSource = Extract<PlaybackSource, { kind: 'audio' }>;

/**
 * Bridges the coordinator to the existing singleton service.
 * The service owns the only <audio> element in the document and drives HLS on that same
 * element, so this adapter never creates an engine and never fakes a status.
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
      if (source.resumePosition) {
        await audioPlaybackService.resumeCurrentTrack();
        return;
      }
      await audioPlaybackService.playTrack(source.track, source.queue);
    },

    pause() {
      audioPlaybackService.pause();
    },

    suspend() {
      audioPlaybackService.pauseForHandoff();
    },

    stop() {
      const activeId = audioPlaybackService.getCurrentTrackId() ?? source?.track.id;
      if (activeId) audioPlaybackService.stopIfCurrentTrack(activeId);
    },

    seek(seconds) {
      audioPlaybackService.seek(seconds);
    },

    setVolume(volume) {
      audioPlaybackService.setVolume(volume);
    },

    setMuted(muted) {
      audioPlaybackService.setMuted(muted);
    },

    destroy() {
      source = null;
    },
  };
}
