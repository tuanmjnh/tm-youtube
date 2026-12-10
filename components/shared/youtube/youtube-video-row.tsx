'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Headphones, Loader2, Play } from 'lucide-react';
import { Artwork } from '@/components/shared/artwork';
import { Button } from '@/components/ui/button';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import {
  formatUploadDate,
  videoDurationLabel,
  youtubePlayerHref,
} from '@/modules/youtube/utils/youtubeFormat';
import {
  isModifiedMouseEvent,
  triggerYouTubeListen,
  triggerYouTubeVideoSelection,
  warmYouTubeIframeApi,
} from '@/modules/youtube/utils/selectYouTubeVideo';
import { useT } from '@/stores/preferences-store';

export function YouTubeVideoRow({
  video,
  onSelect,
  showActions = true,
}: {
  video: YouTubeVideoItem;
  onSelect?: () => void;
  showActions?: boolean;
}) {
  const { t, locale } = useT();
  const search = useSearchParams().toString();
  const [listening, setListening] = React.useState(false);
  const duration = videoDurationLabel(video);
  const uploaded = formatUploadDate(video.publishedAt, locale);
  const href = youtubePlayerHref(video.videoId, search);

  const handleWatchClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (isModifiedMouseEvent(event)) return;
    triggerYouTubeVideoSelection(video);
    onSelect?.();
  };

  const handleListen = async () => {
    if (listening) return;
    setListening(true);
    try {
      await triggerYouTubeListen(video, {
        preparing: t.youtube.listenPreparing,
        downloading: t.youtube.listenDownloading,
        error: t.youtube.listenError,
      });
    } finally {
      setListening(false);
    }
  };

  if (!showActions) {
    return (
      <Link
        href={href}
        scroll={false}
        onPointerEnter={warmYouTubeIframeApi}
        onClick={handleWatchClick}
        className="flex items-start gap-2.5 rounded-[10px] border border-border bg-card p-2 transition-colors hover:bg-accent/50"
      >
        <Artwork
          src={video.thumbnailUrl}
          alt={video.title}
          kind="youtube"
          aspectRatio="video"
          className="w-28 rounded-[6px]"
        >
          {duration && (
            <span className="absolute bottom-1 right-1 rounded-[3px] bg-black/80 px-1 py-0.5 font-mono text-[9px] font-medium text-white tabular-nums">
              {duration}
            </span>
          )}
        </Artwork>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-xs font-medium text-foreground">{video.title}</p>
          <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">
            {[video.channelTitle, uploaded].filter(Boolean).join(' · ')}
          </p>
        </div>
      </Link>
    );
  }

  return (
    <div
      onPointerEnter={warmYouTubeIframeApi}
      className="flex items-start gap-2.5 rounded-[10px] border border-border bg-card p-2 transition-colors hover:border-foreground/25"
    >
      <Link
        href={href}
        scroll={false}
        onClick={handleWatchClick}
        onFocus={warmYouTubeIframeApi}
        className="shrink-0"
      >
        <Artwork
          src={video.thumbnailUrl}
          alt={video.title}
          kind="youtube"
          aspectRatio="video"
          className="w-28 rounded-[6px]"
        >
          {duration && (
            <span className="absolute bottom-1 right-1 rounded-[3px] bg-black/80 px-1 py-0.5 font-mono text-[9px] font-medium text-white tabular-nums">
              {duration}
            </span>
          )}
        </Artwork>
      </Link>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div>
          <Link
            href={href}
            scroll={false}
            onClick={handleWatchClick}
            className="line-clamp-2 block text-xs font-medium text-foreground transition-colors hover:text-primary"
          >
            {video.title}
          </Link>
          <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
            {[video.channelTitle, uploaded].filter(Boolean).join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="xs" asChild>
            <Link
              href={href}
              scroll={false}
              onClick={handleWatchClick}
              title={t.youtube.watchWithVideo}
              aria-label={`${t.youtube.watchWithVideo}: ${video.title}`}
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
            title={t.youtube.listenAudioOnly}
            aria-label={`${t.youtube.listenAudioOnly}: ${video.title}`}
          >
            {listening ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Headphones className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{t.youtube.listen}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
