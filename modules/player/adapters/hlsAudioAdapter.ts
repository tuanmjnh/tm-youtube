import type { AdapterEvent } from '@/modules/player/domain/playbackAdapter';
import type { TrackRecord } from '@/storage/db/mediaDb';
import { loadHls } from './hlsLoader';

export function isHlsSource(track: TrackRecord): boolean {
  return track.sourceType === 'hls-audio' || track.url?.toLowerCase().includes('.m3u8') === true;
}

/**
 * hls.js picks the muxed variant when handed a master playlist, so an <audio> element would
 * still download video segments. Pick the DEFAULT audio rendition from the master instead.
 * Returns the original URL for media playlists, and when the master has no separate audio group.
 */
export function pickAudioRenditionUrl(master: string, fallback: string): string {
  if (!master.includes('#EXT-X-STREAM-INF')) return fallback;
  const tags = master.split(/\r?\n/).filter((line) => line.startsWith('#EXT-X-MEDIA:'));
  const audio = tags.filter((line) => /TYPE=AUDIO/.test(line));
  const preferred = audio.find((line) => /(^|,)DEFAULT=YES(,|$)/.test(line)) ?? audio[0];
  return preferred?.match(/URI="([^"]+)"/)?.[1] ?? fallback;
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
  const sourceUrl = track.url as string;

  if (Hls.isSupported()) {
    let url = sourceUrl;
    try {
      // CORS-less masters just fall through to the master URL.
      const master = await fetch(sourceUrl).then((res) => (res.ok ? res.text() : ''));
      url = pickAudioRenditionUrl(master, sourceUrl);
    } catch {
      // shortcut: a CORS-blocked master keeps muxed video segments on the audio element; upgrade only if CORS-proxying the manifest becomes acceptable.
      // Keep the master URL; hls.js will still play.
    }
    hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
    hls.on(Hls.Events.MANIFEST_PARSED, () => emit({ type: 'status', status: 'loading' }));
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) fail(`HLS audio failed: ${data.details ?? data.type ?? 'unknown'}`);
    });
    hls.loadSource(url);
    hls.attachMedia(audio);
  } else if (audio.canPlayType('application/vnd.apple.mpegurl')) {
    audio.src = sourceUrl;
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
