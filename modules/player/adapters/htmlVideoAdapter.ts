import type { AdapterEvent, PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';
import { capabilityFor } from '@/modules/player/domain/playbackSource';
import {
  attachStandaloneVideoSource,
  type AttachedVideoSession,
} from '@/modules/video/playback/hlsVideoAdapter';
import { createOpfsObjectUrl } from '@/storage/opfs/opfsStorage';

type VideoSource = Extract<Parameters<PlaybackAdapter['attach']>[1], { kind: 'video' }>;

export function createHtmlVideoAdapter(): PlaybackAdapter {
  let videoEl: HTMLVideoElement | null = null;
  let session: AttachedVideoSession | null = null;
  let objectUrl: string | null = null;

  const cleanup = () => {
    session?.destroy();
    session = null;
    videoEl?.pause();
    videoEl?.removeAttribute('src');
    videoEl?.remove();
    videoEl = null;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  return {
    kind: 'video',
    capabilities: capabilityFor('video'),

    async attach(host, next, emit: (event: AdapterEvent) => void) {
      if (next.kind !== 'video') throw new Error('htmlVideoAdapter only handles video sources.');
      const source: VideoSource = next;
      const target = source.target;

      cleanup();

      const wrapper = document.createElement('div');
      wrapper.className = 'aspect-video w-full';
      const video = document.createElement('video');
      video.playsInline = true;
      video.controls = true;
      video.className = 'h-full w-full bg-black';
      wrapper.appendChild(video);
      host.appendChild(wrapper);
      videoEl = video;

      video.addEventListener('playing', () => emit({ type: 'status', status: 'playing' }));
      video.addEventListener('pause', () => emit({ type: 'status', status: 'paused' }));
      video.addEventListener('waiting', () => emit({ type: 'status', status: 'buffering' }));
      video.addEventListener('ended', () => emit({ type: 'status', status: 'ended' }));
      video.addEventListener('timeupdate', () =>
        emit({
          type: 'progress',
          positionSeconds: video.currentTime || 0,
          durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
        })
      );

      let src = target.src;
      if (!src && target.opfsKey) {
        const url = await createOpfsObjectUrl(target.opfsKey);
        objectUrl = url;
        src = url ?? undefined;
      }
      if (!src) throw new Error('Video source is unavailable.');

      session = await attachStandaloneVideoSource(video, {
        src,
        isHls: target.isHls ?? src.includes('.m3u8'),
        onError: (message) => emit({ type: 'error', message }),
      });
    },

    async play() {
      if (!videoEl) throw new Error('Video source is not attached.');
      await videoEl.play();
    },

    pause() {
      videoEl?.pause();
    },

    stop() {
      cleanup();
    },

    seek(seconds) {
      if (videoEl) videoEl.currentTime = seconds;
    },

    setVolume(volume) {
      if (videoEl) videoEl.volume = Math.max(0, Math.min(1, volume));
    },

    setMuted(muted) {
      if (videoEl) videoEl.muted = muted;
    },

    destroy() {
      cleanup();
    },
  };
}
