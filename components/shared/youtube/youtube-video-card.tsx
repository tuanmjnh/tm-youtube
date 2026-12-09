'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Copy, ExternalLink, Headphones, Loader2, MoreHorizontal, Play, Share2, Youtube } from 'lucide-react';
import { toast } from 'sonner';
import { Artwork } from '@/components/shared/artwork';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import {
  isYouTubeBookmarked,
  listenToYouTubeVideo,
  toggleYouTubeBookmark,
} from '@/modules/youtube/services/youtubeLibraryService';
import {
  formatUploadDate,
  formatViewCount,
  videoDurationLabel,
  youtubeExternalUrl,
  youtubePlayerHref,
} from '@/modules/youtube/utils/youtubeFormat';
import {
  isModifiedMouseEvent,
  triggerYouTubeVideoSelection,
  warmYouTubeIframeApi,
} from '@/modules/youtube/utils/selectYouTubeVideo';
import { useT } from '@/stores/preferences-store';

export const YouTubeVideoCard = React.memo(function YouTubeVideoCard({
  video,
}: {
  video: YouTubeVideoItem;
}) {
  const { t, locale } = useT();
  const search = useSearchParams().toString();
  const [saved, setSaved] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const duration = videoDurationLabel(video);
  const views = formatViewCount(video.viewCount, locale);
  const uploaded = formatUploadDate(video.publishedAt, locale);
  const meta = [video.channelTitle, views ? `${views} ${t.youtube.views}` : null, uploaded]
    .filter(Boolean)
    .join(' · ');

  React.useEffect(() => {
    let active = true;
    void isYouTubeBookmarked(video.videoId).then((value) => {
      if (active) setSaved(value);
    });
    return () => {
      active = false;
    };
  }, [video.videoId]);

  const handleSave = async () => {
    const next = await toggleYouTubeBookmark(video);
    setSaved(next);
    toast.success(next ? t.youtube.saved : t.youtube.removed);
  };

  const handleListen = async () => {
    setListening(true);
    const toastId = toast.loading(t.youtube.listenPreparing);
    try {
      await listenToYouTubeVideo(video, (stage) => {
        toast.loading(stage === 'extract' ? t.youtube.listenPreparing : t.youtube.listenDownloading, {
          id: toastId,
        });
      });
      toast.dismiss(toastId);
    } catch (err) {
      toast.error(t.youtube.listenError, {
        id: toastId,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setListening(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(youtubeExternalUrl(video.videoId));
      toast.success(t.youtube.linkCopied);
    } catch {
      toast.error(t.youtube.errorDesc);
    }
  };

  const share = async () => {
    const url = youtubeExternalUrl(video.videoId);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: video.title, url });
        return;
      } catch {
        return;
      }
    }
    await copyLink();
  };

  const handleWatchClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (isModifiedMouseEvent(event)) return;
    triggerYouTubeVideoSelection(video);
  };

  return (
    <div
      className="group flex flex-col overflow-hidden rounded-[12px] border border-border bg-card transition-colors hover:border-foreground/25"
      onPointerEnter={warmYouTubeIframeApi}
    >
      <Link
        href={youtubePlayerHref(video.videoId, search)}
        scroll={false}
        onClick={handleWatchClick}
        onFocus={warmYouTubeIframeApi}
        className="relative block"
      >
        <Artwork
          src={video.thumbnailUrl}
          alt={video.title}
          kind="youtube"
          aspectRatio="video"
          size="full"
          className="rounded-none border-0 border-b border-border"
        >
          {duration && (
            <span className="absolute bottom-2 right-2 rounded-[4px] bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
              {duration}
            </span>
          )}
        </Artwork>
      </Link>

      <div className="flex flex-1 flex-col justify-between gap-3 p-3">
        <div>
          <Link
            href={youtubePlayerHref(video.videoId, search)}
            scroll={false}
            onClick={handleWatchClick}
            className="line-clamp-2 text-[13px] font-semibold leading-snug text-foreground transition-colors hover:text-primary"
          >
            {video.title}
          </Link>
          <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{meta}</p>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border pt-1">
          <div className="flex items-center gap-1">
            <Button size="xs" asChild>
              <Link
                href={youtubePlayerHref(video.videoId, search)}
                scroll={false}
                onClick={handleWatchClick}
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                <span>{t.youtube.watch}</span>
              </Link>
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void handleListen()}
              disabled={listening}
              aria-label={`${t.youtube.listen}: ${video.title}`}
            >
              {listening ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Headphones className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{t.youtube.listen}</span>
            </Button>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={t.youtube.moreActions}>
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={() => void handleSave()}>
                <Youtube className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{saved ? t.youtube.saved : t.youtube.saveLink}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void copyLink()}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.youtube.copyLink}</span>
              </DropdownMenuItem>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <DropdownMenuItem onSelect={() => void share()}>
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.youtube.share}</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <a href={youtubeExternalUrl(video.videoId)} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.youtube.openInYoutube}</span>
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
});
