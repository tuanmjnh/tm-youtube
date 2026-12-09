import type * as React from 'react';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { loadYouTubeIframeApi } from '@/modules/player/adapters/youtubeApiLoader';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';

export function isModifiedMouseEvent(e: React.MouseEvent): boolean {
  return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
}

export function warmYouTubeIframeApi(): void {
  void loadYouTubeIframeApi().catch(() => undefined);
}

/**
 * Triggers YouTube source selection synchronously within the user's click/tap
 * event so mobile browsers preserve the user-activation token for autoplay.
 */
export function triggerYouTubeVideoSelection(
  video: Pick<
    YouTubeVideoItem,
    'videoId' | 'title' | 'thumbnailUrl' | 'channelTitle' | 'madeForKids' | 'embeddable'
  >
): void {
  if (video.embeddable === false) return;
  void playerCoordinator.selectSource(
    {
      kind: 'youtube-embed',
      id: video.videoId,
      videoId: video.videoId,
      title: video.title,
      thumbnailUrl: video.thumbnailUrl,
      channelTitle: video.channelTitle,
      madeForKids: video.madeForKids,
    },
    { autoplay: true, origin: 'user-action' }
  );
}
