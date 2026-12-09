import type { AdapterEvent } from '@/modules/player/domain/playbackAdapter';
import type { TrackRecord } from '@/storage/db/mediaDb';
import { loadHls } from './hlsLoader';

export function isHlsSource(track: TrackRecord): boolean {
  return track.sourceType === 'hls-audio' || track.url?.toLowerCase().includes('.m3u8') === true;
}

export interface HlsAudioEngine {
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  destroy(): void;
}

/**
 * Audio-only HLS branch. hls.js is imported lazily here, so the main bundle never
 * pays for it unless a track really is HLS.
 */
export async function createHlsAudioEngine(
  host: HTMLElement,
  track: TrackRecord,
  emit: (event: AdapterEvent) => void
): Promise<HlsAudioEngine> {
  const audio = document.createElement('audio');
  audio.preload = 'metadata';
  audio.className = 'hidden';
  host.appendChild(audio);

  const fail = (message: string) => emit({ type: 'error', message });

  audio.addEventListener('playing', () => emit({ type: 'status', status: 'playing' }));
  audio.addEventListener('pause', () => emit({ type: 'status', status: 'paused' }));
  audio.addEventListener('waiting', () => emit({ type: 'status', status: 'buffering' }));
  audio.addEventListener('ended', () => emit({ type: 'status', status: 'ended' }));
  audio.addEventListener('timeupdate', () =>
    emit({
      type: 'progress',
      positionSeconds: audio.currentTime || 0,
      durationSeconds: Number.isFinite(audio.duration) ? audio.duration : 0,
    })
  );
  audio.addEventListener('error', () => fail('Unable to play this HLS audio source.'));

  const Hls = await loadHls();
  let detachNative = false;
  let hls: InstanceType<typeof Hls> | null = null;

  if (Hls.isSupported()) {
    hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
    hls.on(Hls.Events.MANIFEST_PARSED, () => emit({ type: 'status', status: 'loading' }));
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) fail(`HLS audio failed: ${data.details ?? data.type ?? 'unknown'}`);
    });
    hls.loadSource(track.url as string);
    hls.attachMedia(audio);
  } else if (audio.canPlayType('application/vnd.apple.mpegurl')) {
    audio.src = track.url as string;
    detachNative = true;
  } else {
    fail('HLS audio is not supported in this browser.');
  }

  return {
    async play() {
      await audio.play();
    },
    pause() {
      audio.pause();
    },
    seek(seconds) {
      if (audio.readyState > 0) audio.currentTime = seconds;
    },
    setVolume(volume) {
      audio.volume = Math.max(0, Math.min(1, volume));
    },
    destroy() {
      hls?.destroy();
      if (detachNative) audio.removeAttribute('src');
      audio.remove();
    },
  };
}
