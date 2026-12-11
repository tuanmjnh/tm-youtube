export type BackgroundAudioPlatform = 'android' | 'ios' | 'desktop' | 'unknown';

export interface BackgroundAudioCapabilities {
  htmlAudio: boolean;
  mediaSession: boolean;
  mediaMetadata: boolean;
  positionState: boolean;
  /** Per-action registration result. Missing actions are unsupported, not broken. */
  actionHandlers: Partial<Record<MediaSessionAction, boolean>>;
  standalone: boolean;
  platform: BackgroundAudioPlatform;
  /** Honest summary: API presence does not guarantee the OS keeps the page alive. */
  summary: 'full' | 'limited' | 'unsupported';
}

const PROBED_ACTIONS: MediaSessionAction[] = [
  'play',
  'pause',
  'stop',
  'previoustrack',
  'nexttrack',
  'seekbackward',
  'seekforward',
  'seekto',
];

function detectPlatform(): BackgroundAudioPlatform {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if (ua.length > 0) return 'desktop';
  return 'unknown';
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

/**
 * Read-only probe. Handlers are set to null, which only clears them; the next playback
 * re-registers them. Never probe while audio is actively playing so lock-screen controls
 * are not dropped underneath the user.
 */
function probeActionHandlers(): Partial<Record<MediaSessionAction, boolean>> {
  const result: Partial<Record<MediaSessionAction, boolean>> = {};
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return result;
  const session = navigator.mediaSession;
  if (typeof session.setActionHandler !== 'function') return result;
  if (session.playbackState === 'playing') {
    for (const action of PROBED_ACTIONS) result[action] = true;
    return result;
  }
  for (const action of PROBED_ACTIONS) {
    try {
      session.setActionHandler(action, null);
      result[action] = true;
    } catch {
      result[action] = false;
    }
  }
  return result;
}

export function getBackgroundAudioCapabilities(): BackgroundAudioCapabilities {
  const mediaSession = typeof navigator !== 'undefined' && 'mediaSession' in navigator;
  const actionHandlers = probeActionHandlers();
  const anyAction = Object.values(actionHandlers).some(Boolean);

  return {
    htmlAudio: typeof Audio !== 'undefined',
    mediaSession,
    mediaMetadata: typeof MediaMetadata !== 'undefined',
    positionState:
      mediaSession &&
      typeof navigator.mediaSession.setPositionState === 'function',
    actionHandlers,
    standalone: detectStandalone(),
    platform: detectPlatform(),
    summary: mediaSession && anyAction ? 'full' : mediaSession ? 'limited' : 'unsupported',
  };
}
