'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Artwork } from '@/components/shared/artwork';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import {
  formatUploadDate,
  videoDurationLabel,
  youtubePlayerHref,
} from '@/modules/youtube/utils/youtubeFormat';
import {
  isModifiedMouseEvent,
  triggerYouTubeVideoSelection,
  warmYouTubeIframeApi,
} from '@/modules/youtube/utils/selectYouTubeVideo';
import { useT } from '@/stores/preferences-store';

export function YouTubeVideoRow({
  video,
  onSelect,
}: {
  video: YouTubeVideoItem;
  onSelect?: () => void;
}) {
  const { locale } = useT();
  const search = useSearchParams().toString();
  const duration = videoDurationLabel(video);
  const uploaded = formatUploadDate(video.publishedAt, locale);

  return (
    <Link
      href={youtubePlayerHref(video.videoId, search)}
      scroll={false}
      onPointerEnter={warmYouTubeIframeApi}
      onClick={(event) => {
        if (isModifiedMouseEvent(event)) return;
        triggerYouTubeVideoSelection(video);
        onSelect?.();
      }}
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
