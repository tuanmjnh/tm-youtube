import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import type { AdapterEvent, PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor, type PlaybackSource } from '@/modules/player/domain/playbackSource';
import { usePlayerStore } from '@/stores/player-store';
import { createHlsAudioEngine, isHlsSource, type HlsAudioEngine } from './hlsAudioAdapter';

type AudioSource = Extract<PlaybackSource, { kind: 'audio' }>;

/**
 * Bridges the coordinator to the existing singleton service.
 * Direct audio: the service owns its <audio> element and writes the same store fields from real
 * media events, so attach() is a no-op and we never fake a status here.
 * HLS audio: a separate <audio> element inside the host, driven by hls.js.
 */
export function createDirectAudioAdapter(): PlaybackAdapter {
  let source: AudioSource | null = null;
  let hls: HlsAudioEngine | null = null;

  const engine = () => hls;

  return {
    kind: 'audio',
    capabilities: capabilityFor('audio'),

    async attach(host, next, emit: (event: AdapterEvent) => void) {
      if (next.kind !== 'audio') throw new Error('directAudioAdapter only handles audio sources.');
      source = next;
      hls = null;
      if (isHlsSource(next.track)) {
        hls = await createHlsAudioEngine(host, next.track, emit);
      }
    },

    async play() {
      if (!source) throw new Error('Audio source is not attached.');
      if (engine()) {
        await engine()!.play();
        return;
      }
      if (source.resumePosition && typeof audioPlaybackService.resumeCurrentTrack === 'function') {
        await audioPlaybackService.resumeCurrentTrack();
        return;
      }
      await audioPlaybackService.playTrack(source.track, source.queue);
    },

    pause() {
      if (engine()) {
        engine()!.pause();
        return;
      }
      const { status } = usePlayerStore.getState();
      if (status === 'playing' || status === 'buffering') void audioPlaybackService.togglePlayPause();
    },

    suspend() {
      if (engine()) {
        engine()!.destroy();
        hls = null;
        return;
      }
      if (typeof audioPlaybackService.pauseForHandoff === 'function') {
        audioPlaybackService.pauseForHandoff();
        return;
      }
      const { status } = usePlayerStore.getState();
      if (status === 'playing' || status === 'buffering') void audioPlaybackService.togglePlayPause();
    },

    stop() {
      if (engine()) {
        engine()!.destroy();
        hls = null;
        return;
      }
      const activeId = usePlayerStore.getState().currentTrack?.id ?? source?.track.id;
      if (activeId) audioPlaybackService.stopIfCurrentTrack(activeId);
    },

    seek(seconds) {
      if (engine()) {
        engine()!.seek(seconds);
        return;
      }
      audioPlaybackService.seek(seconds);
    },

    setVolume(volume) {
      if (engine()) {
        engine()!.setVolume(volume);
        return;
      }
      audioPlaybackService.setVolume(volume);
    },

    setMuted(muted) {
      if (usePlayerStore.getState().muted !== muted) audioPlaybackService.toggleMute();
    },

    // The service is a singleton that outlives this adapter; the HLS engine does not.
    destroy() {
      hls?.destroy();
      hls = null;
      source = null;
    },
  };
}
