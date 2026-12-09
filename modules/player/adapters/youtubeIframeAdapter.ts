import type { AdapterEvent, PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor, type PlaybackStatus } from '@/modules/player/domain/playbackSource';
import { loadYouTubeIframeApi, type YouTubePlayer } from './youtubeApiLoader';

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

/**
 * Official visible IFrame player. The app never extracts YouTube media for this path;
 * the video really plays inside YouTube's own widget.
 */
export function createYouTubeIframeAdapter(): PlaybackAdapter {
  let player: YouTubePlayer | null = null;
  let wrapper: HTMLDivElement | null = null;

  const cleanup = () => {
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

    async attach(host, source, emit: (event: AdapterEvent) => void) {
      if (source.kind !== 'youtube-embed') {
        throw new Error('youtubeIframeAdapter only handles youtube-embed sources.');
      }
      cleanup();

      wrapper = document.createElement('div');
      // Force the API-created iframe to fill the box; it defaults to 640x360.
      wrapper.className =
        'relative aspect-video w-full [&_iframe]:absolute [&_iframe]:inset-0 [&_iframe]:h-full [&_iframe]:w-full';
      const mount = document.createElement('div');
      wrapper.appendChild(mount);
      host.appendChild(wrapper);

      const YT = await loadYouTubeIframeApi();
      player = new YT.Player(mount, {
        videoId: source.videoId,
        host: youtubeEmbedOrigin(source.madeForKids),
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          modestbranding: 1,
          enablejsapi: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => emit({ type: 'status', status: 'loading' }),
          onStateChange: (event) => {
            emit({ type: 'status', status: mapPlayerState(event.data) });
          },
          onError: (event) => emit({ type: 'error', message: `YouTube player error (${event.data})` }),
          onAutoplayBlocked: () => emit({ type: 'status', status: 'blocked' }),
        },
      });
    },

    async play() {
      if (!player) throw new Error('YouTube source is not attached.');
      player.playVideo();
    },

    pause() {
      player?.pauseVideo();
    },

    stop() {
      cleanup();
    },

    seek(seconds) {
      player?.seekTo(seconds, true);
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
