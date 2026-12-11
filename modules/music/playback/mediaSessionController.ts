export interface MediaSessionTrackInfo {
  title: string;
  artist?: string | null;
  album?: string | null;
  artworkUrl?: string | null;
}

export interface MediaSessionActionHandlers {
  play: () => void | Promise<void>;
  pause: () => void;
  stop: () => void;
  previous: () => void | Promise<void>;
  next: () => void | Promise<void>;
  seek: (seconds: number) => void;
  getPosition: () => number;
  getDuration: () => number;
}

const FALLBACK_ARTWORK = '/icons/pwa-512x512.png';

export function supportsMediaSession(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

function setHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null): void {
  if (!supportsMediaSession()) return;
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // Per-action support varies by browser; one unsupported action must not break the rest.
  }
}

function validSeekOffset(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 10;
}

export function applyMediaSessionMetadata(track: MediaSessionTrackInfo): void {
  if (!supportsMediaSession() || typeof MediaMetadata === 'undefined') return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'TM-Youtube',
      artist: track.artist || 'TM Media',
      album: track.album || 'Local Library',
      artwork: [
        {
          src: track.artworkUrl || FALLBACK_ARTWORK,
          sizes: '512x512',
          type: track.artworkUrl ? 'image/jpeg' : 'image/png',
        },
      ],
    });
  } catch {
    // Metadata is optional; playback continues without it.
  }
}

/**
 * Registers explicit handlers. `play` always plays and `pause` always pauses — never a
 * toggle, so duplicate or delayed OS controls cannot invert the intended state.
 */
export function registerMediaSessionActions(actions: MediaSessionActionHandlers): void {
  if (!supportsMediaSession()) return;

  setHandler('play', () => void actions.play());
  setHandler('pause', () => actions.pause());
  setHandler('stop', () => actions.stop());
  setHandler('previoustrack', () => void actions.previous());
  setHandler('nexttrack', () => void actions.next());
  setHandler('seekbackward', (details) => {
    actions.seek(actions.getPosition() - validSeekOffset(details.seekOffset));
  });
  setHandler('seekforward', (details) => {
    actions.seek(actions.getPosition() + validSeekOffset(details.seekOffset));
  });
  setHandler('seekto', (details) => {
    const time = details.seekTime;
    if (typeof time === 'number' && Number.isFinite(time) && time >= 0) {
      actions.seek(time);
    }
  });
}

export function setMediaSessionPlaybackState(state: MediaSessionPlaybackState): void {
  if (!supportsMediaSession()) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    // Ignore read-only MediaSession environments
  }
}

export function updateMediaSessionPosition(
  getPosition: () => number,
  getDuration: () => number,
  playbackRate = 1
): void {
  if (
    !supportsMediaSession() ||
    typeof navigator.mediaSession.setPositionState !== 'function'
  ) {
    return;
  }
  const duration = getDuration();
  const position = getPosition();
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isFinite(position) ||
    position < 0 ||
    position > duration
  ) {
    return;
  }
  try {
    navigator.mediaSession.setPositionState({
      duration,
      position,
      playbackRate: Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1,
    });
  } catch {
    // Invalid state (e.g. before metadata) is not fatal.
  }
}

export function clearMediaSession(): void {
  if (!supportsMediaSession()) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  } catch {
    // Ignore read-only MediaSession environments
  }
}
