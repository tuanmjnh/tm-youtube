'use client';

import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';

export interface VideoQualityLevel {
  index: number;
  height?: number;
  width?: number;
  bitrate: number;
  label: string;
}

export interface VideoCapabilitiesReport {
  supported: boolean;
  smooth: boolean;
  powerEfficient: boolean;
}

export async function probeVideoDecodingSupport(params: {
  contentType?: string;
  width?: number;
  height?: number;
  bitrate?: number;
}): Promise<VideoCapabilitiesReport> {
  if (
    typeof navigator === 'undefined' ||
    !('mediaCapabilities' in navigator) ||
    typeof navigator.mediaCapabilities.decodingInfo !== 'function'
  ) {
    return { supported: true, smooth: true, powerEfficient: false };
  }

  try {
    const info = await navigator.mediaCapabilities.decodingInfo({
      type: 'media-source',
      video: {
        contentType: params.contentType || 'video/mp4; codecs="avc1.42E01E"',
        width: params.width || 1280,
        height: params.height || 720,
        bitrate: params.bitrate || 2_500_000,
        framerate: 30,
      },
    });
    return {
      supported: info.supported,
      smooth: info.smooth,
      powerEfficient: info.powerEfficient,
    };
  } catch {
    return { supported: true, smooth: true, powerEfficient: false };
  }
}

export interface AttachedVideoSession {
  setLevel: (levelIndex: number) => void;
  destroy: () => void;
}

export async function attachStandaloneVideoSource(
  videoEl: HTMLVideoElement,
  options: {
    src: string;
    isHls: boolean;
    onLevels?: (levels: VideoQualityLevel[]) => void;
    onError?: (message: string) => void;
  }
): Promise<AttachedVideoSession> {
  if (isYouTubeUrl(options.src)) {
    throw new Error(
      'YOUTUBE_OFFICIAL_PLAYER_ONLY: YouTube streams cannot play in the standalone video adapter.'
    );
  }

  if (!options.isHls) {
    videoEl.src = options.src;
    return {
      setLevel: () => undefined,
      destroy: () => {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      },
    };
  }

  // Lazy-load hls.js ONLY when an HLS stream is opened
  const HlsModule = await import('hls.js');
  const Hls = HlsModule.default;

  if (Hls.isSupported()) {
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: 30,
    });

    hls.loadSource(options.src);
    hls.attachMedia(videoEl);

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const mapped: VideoQualityLevel[] = hls.levels.map((lvl, idx) => ({
        index: idx,
        height: lvl.height || undefined,
        width: lvl.width || undefined,
        bitrate: lvl.bitrate,
        label: lvl.height
          ? `${lvl.height}p (${Math.round(lvl.bitrate / 1000)} kbps)`
          : `${Math.round(lvl.bitrate / 1000)} kbps`,
      }));
      options.onLevels?.(mapped);
    });

    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) {
        options.onError?.(`HLS playback error (${data.type}: ${data.details})`);
      }
    });

    return {
      setLevel: (levelIndex: number) => {
        hls.currentLevel = levelIndex;
      },
      destroy: () => {
        hls.destroy();
      },
    };
  }

  if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
    videoEl.src = options.src;
    return {
      setLevel: () => undefined,
      destroy: () => {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      },
    };
  }

  throw new Error('HLS playback is not supported in this browser.');
}
