import type { AdapterEvent, PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import {
  capabilityFor,
  type PlaybackSource,
  type PlaybackStatus,
  type SelectSourceOptions,
} from '@/modules/player/domain/playbackSource';
import { usePlayerStore } from '@/stores/player-store';
import { loadYouTubeIframeApi, type YouTubePlayer } from './youtubeApiLoader';

const READY_TIMEOUT_MS = 12_000;
const PROGRESS_POLL_MS = 500;

export function mapPlayerState(state: number): PlaybackStatus {
  switch (state) {
    case 1:
      return 'playing';
    case 2:
      return 'paused';
    case 3:
      return 'buffering';
    case 0:
      return 'ended';
    default:
      return 'loading';
  }
}

export function youtubeEmbedOrigin(madeForKids = false): string {
  // Made for Kids uses the privacy-enhanced embed, same as the old watch page.
  return madeForKids ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
}

function shouldAutoplayOption(options?: SelectSourceOptions): boolean {
  if (!options) return true;
  if (options.autoplay === false) return false;
  if (options.origin === 'deep-link' || options.origin === 'restore') return false;
  return true;
}

/**
 * Official visible IFrame player. The app never extracts YouTube media for this path;
 * awaits `onReady` before commands run and reuses the single iframe via `loadVideoById`.
 */
export function createYouTubeIframeAdapter(): PlaybackAdapter {
  let player: YouTubePlayer | null = null;
  let wrapper: HTMLDivElement | null = null;
  let ready = false;
  let activeOrigin: string | null = null;
  let activeEmit: ((event: AdapterEvent) => void) | null = null;
  let adapterGen = 0;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let abortPendingReady: (() => void) | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const emitProgressSnapshot = () => {
    if (!player || !activeEmit) return;
    try {
      const pos = typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : 0;
      const dur = typeof player.getDuration === 'function' ? player.getDuration() : 0;
      activeEmit({
        type: 'progress',
        positionSeconds: Number.isFinite(pos) && pos >= 0 ? pos : 0,
        durationSeconds: Number.isFinite(dur) && dur >= 0 ? dur : 0,
      });
    } catch {
      // Ignore transient iframe bridge reads
    }
  };

  const startPolling = () => {
    stopPolling();
    pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      emitProgressSnapshot();
    }, PROGRESS_POLL_MS);
  };

  const applyInitialStoreAudioSettings = (targetPlayer: YouTubePlayer) => {
    try {
      const { volume, muted } = usePlayerStore.getState();
      targetPlayer.setVolume(Math.round(Math.max(0, Math.min(1, volume)) * 100));
      if (muted) targetPlayer.mute();
      else targetPlayer.unMute();
    } catch {
      // Ignore read errors before iframe finishes initializing
    }
  };

  const cleanup = () => {
    adapterGen += 1;
    stopPolling();
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    abortPendingReady?.();
    abortPendingReady = null;
    ready = false;
    activeEmit = null;
    activeOrigin = null;
    try {
      player?.destroy();
    } catch {
      // destroy() throws if the iframe was already torn down.
    }
    player = null;
    wrapper?.remove();
    wrapper = null;
  };

  return {
    kind: 'youtube-embed',
    capabilities: capabilityFor('youtube-embed'),

    async attach(host, source, emit: (event: AdapterEvent) => void, options) {
      if (source.kind !== 'youtube-embed') {
        throw new Error('youtubeIframeAdapter only handles youtube-embed sources.');
      }
      cleanup();

      const myGen = ++adapterGen;
      const embedOrigin = youtubeEmbedOrigin(source.madeForKids);
      const wantAutoplay = shouldAutoplayOption(options);

      activeOrigin = embedOrigin;
      activeEmit = emit;

      wrapper = document.createElement('div');
      // Force the API-created iframe to fill the box; it defaults to 640x360.
      wrapper.className =
        'relative aspect-video w-full [&_iframe]:absolute [&_iframe]:inset-0 [&_iframe]:h-full [&_iframe]:w-full';
      const mount = document.createElement('div');
      wrapper.appendChild(mount);
      host.appendChild(wrapper);

      const YT = await loadYouTubeIframeApi();
      if (myGen !== adapterGen) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          abortPendingReady = null;
          if (readyTimer !== null) {
            clearTimeout(readyTimer);
            readyTimer = null;
          }
          if (err) reject(err);
          else resolve();
        };

        abortPendingReady = () => finish();

        readyTimer = setTimeout(() => {
          finish(new Error('YouTube player took too long to become ready.'));
        }, READY_TIMEOUT_MS);

        player = new YT.Player(mount, {
          videoId: source.videoId,
          host: embedOrigin,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: wantAutoplay ? 1 : 0,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (myGen !== adapterGen) {
                finish();
                return;
              }
              ready = true;
              applyInitialStoreAudioSettings(event.target);
              emitProgressSnapshot();
              if (!wantAutoplay) {
                activeEmit?.({ type: 'status', status: 'paused' });
              }
              finish();
            },
            onStateChange: (event) => {
              if (myGen !== adapterGen) return;
              const nextStatus = mapPlayerState(event.data);
              emitProgressSnapshot();
              if (nextStatus === 'playing' || nextStatus === 'buffering') {
                startPolling();
              } else {
                stopPolling();
              }
              activeEmit?.({ type: 'status', status: nextStatus });
            },
            onError: (event) => {
              if (myGen !== adapterGen) return;
              stopPolling();
              const msg = `YouTube player error (${event.data})`;
              if (!ready) {
                finish(new Error(msg));
                return;
              }
              activeEmit?.({ type: 'error', message: msg });
            },
            onAutoplayBlocked: () => {
              if (myGen !== adapterGen) return;
              stopPolling();
              activeEmit?.({ type: 'status', status: 'blocked' });
            },
          },
        });
      });
    },

    async updateSource(source: PlaybackSource, emit: (event: AdapterEvent) => void, options) {
      if (source.kind !== 'youtube-embed' || !player || !ready) {
        return false;
      }
      const nextOrigin = youtubeEmbedOrigin(source.madeForKids);
      if (nextOrigin !== activeOrigin) {
        return false;
      }

      adapterGen += 1;
      stopPolling();
      activeEmit = emit;
      emit({ type: 'progress', positionSeconds: 0, durationSeconds: 0 });

      const wantAutoplay = shouldAutoplayOption(options);
      if (wantAutoplay) {
        player.loadVideoById(source.videoId);
      } else if (typeof player.cueVideoById === 'function') {
        player.cueVideoById(source.videoId);
        emit({ type: 'status', status: 'paused' });
      } else {
        player.loadVideoById(source.videoId);
        player.pauseVideo();
        emit({ type: 'status', status: 'paused' });
      }
      return true;
    },

    async play() {
      if (!player || !ready) throw new Error('YouTube source is not attached.');
      player.playVideo();
    },

    pause() {
      stopPolling();
      player?.pauseVideo();
    },

    stop() {
      cleanup();
    },

    seek(seconds) {
      if (!player || !ready) return;
      player.seekTo(seconds, true);
      activeEmit?.({
        type: 'progress',
        positionSeconds: Math.max(0, seconds),
        durationSeconds:
          typeof player.getDuration === 'function' && Number.isFinite(player.getDuration())
            ? player.getDuration()
            : 0,
      });
    },

    setVolume(volume) {
      player?.setVolume(Math.round(Math.max(0, Math.min(1, volume)) * 100));
    },

    setMuted(muted) {
      if (muted) player?.mute();
      else player?.unMute();
    },

    destroy() {
      cleanup();
    },
  };
}
