import type * as React from 'react';
import { toast } from 'sonner';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { loadYouTubeIframeApi } from '@/modules/player/adapters/youtubeApiLoader';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import { listenToYouTubeVideo } from '@/modules/youtube/services/youtubeLibraryService';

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

export interface ListenToastMessages {
  preparing: string;
  downloading: string;
  error: string;
}

export async function triggerYouTubeListen(
  video: YouTubeVideoItem,
  messages: ListenToastMessages
): Promise<boolean> {
  const toastId = toast.loading(messages.preparing);
  try {
    await listenToYouTubeVideo(video, (stage) => {
      toast.loading(stage === 'extract' ? messages.preparing : messages.downloading, {
        id: toastId,
      });
    });
    toast.dismiss(toastId);
    return true;
  } catch (err) {
    toast.error(messages.error, {
      id: toastId,
      description: err instanceof Error ? err.message : undefined,
    });
    return false;
  }
}
