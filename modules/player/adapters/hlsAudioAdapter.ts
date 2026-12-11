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

export interface HlsController {
  destroy(): void;
}

/**
 * Attaches hls.js to the caller-owned audio element. The playback service owns that element
 * for the whole app session, so this only manages the streaming controller: no second
 * <audio> element is ever created here.
 */
export async function attachHlsToElement(
  audio: HTMLAudioElement,
  sourceUrl: string,
  onFatalError: (message: string) => void
): Promise<HlsController> {
  const Hls = await loadHls();

  if (Hls.isSupported()) {
    let url = sourceUrl;
    try {
      // CORS-less masters just fall through to the master URL.
      const master = await fetch(sourceUrl).then((res) => (res.ok ? res.text() : ''));
      url = pickAudioRenditionUrl(master, sourceUrl);
    } catch {
      // shortcut: a CORS-blocked master keeps muxed video segments on the audio element; upgrade only if CORS-proxying the manifest becomes acceptable.
    }
    const hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) onFatalError(`HLS audio failed: ${data.details ?? data.type ?? 'unknown'}`);
    });
    hls.loadSource(url);
    hls.attachMedia(audio);
    return { destroy: () => hls.destroy() };
  }

  if (audio.canPlayType('application/vnd.apple.mpegurl')) {
    audio.src = sourceUrl;
    return {
      destroy: () => {
        if (audio.src === sourceUrl) audio.removeAttribute('src');
      },
    };
  }

  throw new Error('HLS audio is not supported in this browser.');
}
