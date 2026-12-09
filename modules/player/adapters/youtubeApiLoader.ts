/* Minimal typing for the official IFrame Player API we actually use. */
export interface YouTubePlayer {
  playVideo(): void;
  pauseVideo(): void;
  loadVideoById(videoId: string): void;
  cueVideoById?(videoId: string): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime?(): number;
  getDuration?(): number;
  getPlayerState?(): number;
  destroy(): void;
}

export interface YouTubePlayerEvent {
  target: YouTubePlayer;
  data: number;
}

export interface YouTubePlayerOptions {
  videoId: string;
  host: string;
  width?: string | number;
  height?: string | number;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: YouTubePlayerEvent) => void;
    onStateChange?: (event: YouTubePlayerEvent) => void;
    onError?: (event: YouTubePlayerEvent) => void;
    onAutoplayBlocked?: () => void;
  };
}

interface YouTubeApi {
  Player: new (el: HTMLElement, options: YouTubePlayerOptions) => YouTubePlayer;
}

interface YouTubeGlobal {
  YT?: YouTubeApi;
  onYouTubeIframeAPIReady?: () => void;
}

let apiPromise: Promise<YouTubeApi> | null = null;

export function loadYouTubeIframeApi(): Promise<YouTubeApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube API requires a browser.'));
  }
  const scope = window as unknown as YouTubeGlobal;
  if (scope.YT?.Player) return Promise.resolve(scope.YT);

  if (!apiPromise) {
    apiPromise = new Promise<YouTubeApi>((resolve, reject) => {
      const existing = document.querySelector('script[data-youtube-iframe-api]');
      scope.onYouTubeIframeAPIReady = () => {
        if (scope.YT?.Player) {
          resolve(scope.YT);
        } else {
          apiPromise = null;
          reject(new Error('YouTube IFrame API loaded without a Player.'));
        }
      };
      if (existing) return;
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.dataset.youtubeIframeApi = 'true';
      script.onerror = () => {
        apiPromise = null;
        reject(new Error('Failed to load the YouTube IFrame API.'));
      };
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}
