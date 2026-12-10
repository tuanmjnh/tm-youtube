'use client';

import * as React from 'react';
import { useQueries } from '@tanstack/react-query';
import { History, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { YouTubeVideoRow } from '@/components/shared/youtube/youtube-video-row';
import type { YouTubeVideoItem, YouTubeVideoResponse } from '@/modules/youtube/domain/types';
import {
  clearYouTubeWatchHistory,
  getYouTubeWatchHistory,
} from '@/modules/youtube/services/youtubeLibraryService';
import { db, type YouTubeBookmarkRecord } from '@/storage/db/mediaDb';
import { useT } from '@/stores/preferences-store';

const SHELF_LIMIT = 6;

function Shelf({
  title,
  description,
  videos,
  onClear,
  clearLabel,
}: {
  title: string;
  description: string;
  videos: YouTubeVideoItem[];
  onClear?: () => void;
  clearLabel?: string;
}) {
  if (videos.length === 0) return null;
  return (
    <section className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-primary" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-foreground">{title}</h2>
            <p className="text-[11px] text-muted-foreground">{description}</p>
          </div>
        </div>
        {onClear && (
          <Button
            size="xs"
            variant="ghost"
            onClick={onClear}
            className="shrink-0 text-muted-foreground"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span>{clearLabel}</span>
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {videos.map((video) => (
          <YouTubeVideoRow key={video.videoId} video={video} />
        ))}
      </div>
    </section>
  );
}

export function ContinueWatchingShelf() {
  const { t } = useT();
  const [videoIds, setVideoIds] = React.useState<string[]>([]);

  React.useEffect(() => {
    const sync = () => {
      setVideoIds(getYouTubeWatchHistory(SHELF_LIMIT));
    };
    sync();
    window.addEventListener('tm-watch-history-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('tm-watch-history-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const results = useQueries({
    queries: videoIds.map((videoId) => ({
      queryKey: ['youtube-video', videoId],
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<YouTubeVideoResponse> => {
        const res = await fetch(`/api/youtube/video/${encodeURIComponent(videoId)}`, { signal });
        if (!res.ok) throw new Error('Failed to load video metadata');
        return res.json();
      },
      staleTime: 10 * 60_000,
      retry: 0,
    })),
  });

  const videos = results
    .map((result) => result.data?.item)
    .filter((item): item is YouTubeVideoItem => Boolean(item));

  return (
    <Shelf
      title={t.home.continueWatching}
      description={t.home.continueWatchingDesc}
      videos={videos}
      clearLabel={t.home.clearHistory}
      onClear={() => {
        clearYouTubeWatchHistory();
        setVideoIds([]);
      }}
    />
  );
}

export function SavedYouTubeShelf() {
  const { t } = useT();
  const [bookmarks, setBookmarks] = React.useState<YouTubeBookmarkRecord[]>([]);

  React.useEffect(() => {
    let active = true;
    void db.youtubeBookmarks
      .orderBy('addedAt')
      .reverse()
      .limit(SHELF_LIMIT)
      .toArray()
      .then((rows) => {
        if (active) setBookmarks(rows);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const videos = bookmarks.map(
    (row): YouTubeVideoItem => ({
      videoId: row.videoId,
      title: row.title,
      channelId: row.channelId ?? '',
      channelTitle: row.channelTitle ?? '',
      thumbnailUrl: row.thumbnailUrl ?? '',
      durationLabel: row.durationLabel,
      metadataFetchedAt: row.metadataFetchedAt ?? 0,
    })
  );

  return <Shelf title={t.home.savedLinks} description={t.home.savedLinksDesc} videos={videos} />;
}
