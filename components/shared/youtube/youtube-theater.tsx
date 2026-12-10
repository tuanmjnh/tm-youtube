'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Headphones,
  Loader2,
  Music,
  Play,
  ShieldCheck,
  X,
  Youtube,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/shared/empty-state';
import { YouTubeNoticeBadges } from '@/components/shared/youtube/youtube-notice-badges';
import { YouTubeVideoRow } from '@/components/shared/youtube/youtube-video-row';
import type {
  YouTubeSearchResponse,
  YouTubeVideoResponse,
} from '@/modules/youtube/domain/types';
import {
  isYouTubeBookmarked,
  recordYouTubeWatch,
  shouldRecordYouTubeWatch,
  toggleYouTubeBookmark,
} from '@/modules/youtube/services/youtubeLibraryService';
import {
  formatUploadDate,
  formatViewCount,
  videoDurationLabel,
  youtubeExternalUrl,
  youtubeMusicExternalUrl,
} from '@/modules/youtube/utils/youtubeFormat';
import {
  findCuratedVideo,
  OFFICIAL_CURATED_YOUTUBE_VIDEOS,
} from '@/modules/youtube/services/youtubeCatalog';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import {
  triggerYouTubeListen,
  triggerYouTubeVideoSelection,
} from '@/modules/youtube/utils/selectYouTubeVideo';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';

/**
 * In-place YouTube theater. The visible player itself is owned by PlayerHost; this
 * component supplies metadata, the non-embeddable escape hatch, and the related list.
 */
export function YouTubeTheater({ videoId }: { videoId: string }) {
  const { t, locale } = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [bookmarkState, setBookmarkState] = React.useState<{ videoId: string; saved: boolean } | null>(null);
  const [listening, setListening] = React.useState(false);
  const isBookmarked = bookmarkState?.videoId === videoId ? bookmarkState.saved : false;
  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const currentSource = usePlayerStore((s) => s.currentSource);
  const isWatchingHere =
    sourceKind === 'youtube-embed' &&
    currentSource?.kind === 'youtube-embed' &&
    currentSource.videoId === videoId;

  const { data: videoData } = useQuery<YouTubeVideoResponse>({
    queryKey: ['youtube-video', videoId],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/youtube/video/${encodeURIComponent(videoId)}`, { signal });
      if (!res.ok) throw new Error('Failed to load video metadata');
      return res.json();
    },
    staleTime: 10 * 60_000,
    retry: 0,
  });

  const video = videoData?.item ?? findCuratedVideo(videoId);
  const channelTitle = video?.channelTitle;

  const { data: relatedData } = useQuery<YouTubeSearchResponse>({
    queryKey: ['youtube-related', videoId, channelTitle],
    queryFn: async ({ signal }) => {
      const q = encodeURIComponent(channelTitle ?? videoId);
      const res = await fetch(`/api/youtube/search?q=${q}&maxResults=10`, { signal });
      if (!res.ok) throw new Error('Failed to load related videos');
      return res.json();
    },
    enabled: Boolean(channelTitle),
    staleTime: 10 * 60_000,
    retry: 0,
  });

  React.useEffect(() => {
    let active = true;
    void isYouTubeBookmarked(videoId).then((value) => {
      if (active) setBookmarkState({ videoId, saved: value });
    });
    return () => {
      active = false;
    };
  }, [videoId]);

  React.useEffect(() => {
    if (shouldRecordYouTubeWatch(video)) recordYouTubeWatch(videoId);
  }, [videoId, video]);

  const activeVideoId = video?.videoId;
  const videoTitle = video?.title;
  const videoThumbnail = video?.thumbnailUrl;
  const videoChannel = video?.channelTitle;
  const videoKids = video?.madeForKids;
  const videoEmbeddable = video?.embeddable;

  React.useEffect(() => {
    if (!activeVideoId || !videoTitle || videoEmbeddable === false) return;
    void playerCoordinator.selectSource(
      {
        kind: 'youtube-embed',
        id: activeVideoId,
        videoId: activeVideoId,
        title: videoTitle,
        thumbnailUrl: videoThumbnail,
        channelTitle: videoChannel,
        madeForKids: videoKids,
      },
      { autoplay: false, origin: 'deep-link' }
    );
  }, [activeVideoId, videoTitle, videoThumbnail, videoChannel, videoKids, videoEmbeddable]);

  // Intentionally do NOT stop playback on unmount so navigating between app tabs keeps the player running.

  const madeForKids = video?.madeForKids === true;
  const duration = video ? videoDurationLabel(video) : undefined;
  const views = formatViewCount(video?.viewCount, locale);
  const uploaded = formatUploadDate(video?.publishedAt, locale);
  const meta = video
    ? [video.channelTitle, views ? `${views} ${t.youtube.views}` : null, uploaded]
        .filter(Boolean)
        .join(' · ')
    : `Video ID: ${videoId}`;

  const related = (relatedData?.items ?? []).filter((item) => item.videoId !== videoId).slice(0, 6);
  const relatedItems =
    related.length > 0
      ? related
      : OFFICIAL_CURATED_YOUTUBE_VIDEOS.filter((item) => item.videoId !== videoId);

  const handleToggleBookmark = async () => {
    if (!video) return;
    const next = await toggleYouTubeBookmark(video);
    setBookmarkState({ videoId: video.videoId, saved: next });
    toast.success(next ? t.youtube.saved : t.youtube.removed);
  };

  const close = () => {
    playerCoordinator.stopPlayback();
    const next = new URLSearchParams(searchParams.toString());
    next.delete('v');
    const query = next.toString();
    router.push(query ? `/?${query}` : '/', { scroll: false });
  };

  const handleWatchNow = () => {
    triggerYouTubeVideoSelection({
      videoId,
      title: video?.title ?? `YouTube Video (${videoId})`,
      thumbnailUrl: video?.thumbnailUrl ?? '',
      channelTitle: video?.channelTitle ?? 'YouTube',
      madeForKids: video?.madeForKids,
      embeddable: video?.embeddable,
    });
  };

  const handleListenAudioOnly = async () => {
    if (listening) return;
    setListening(true);
    try {
      await triggerYouTubeListen(
        video ?? {
          videoId,
          title: `YouTube Video (${videoId})`,
          channelId: '',
          channelTitle: 'YouTube',
          thumbnailUrl: '',
          metadataFetchedAt: 0,
        },
        {
          preparing: t.youtube.listenPreparing,
          downloading: t.youtube.listenDownloading,
          error: t.youtube.listenError,
        }
      );
    } finally {
      setListening(false);
    }
  };

  const noticeText = videoData?.notice
    ? videoData.errorCode === 'YOUTUBE_API_KEY_MISSING'
      ? t.youtube.noticeApiKeyMissing
      : videoData.errorCode === 'YOUTUBE_VIDEO_UNAVAILABLE'
        ? t.youtube.noticeVideoUnavailable
        : t.youtube.noticeCuratedFallback
    : undefined;

  return (
    <section className="space-y-4" aria-label={video?.title ?? t.youtube.moreVideos}>
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={close} aria-label={t.youtube.closeTheater}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.youtube.closeTheater}</span>
          </Button>
          {!isWatchingHere && video?.embeddable !== false && (
            <Button
              size="sm"
              onClick={handleWatchNow}
              title={t.youtube.watchWithVideo}
              aria-label={t.youtube.watchWithVideo}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.youtube.watch}</span>
            </Button>
          )}
          <Button
            size="sm"
            variant={isWatchingHere ? 'secondary' : 'outline'}
            onClick={() => void handleListenAudioOnly()}
            disabled={listening}
            title={t.youtube.listenAudioOnly}
            aria-label={t.youtube.listenAudioOnly}
          >
            {listening ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{t.youtube.listen}</span>
          </Button>
          <YouTubeNoticeBadges
            items={[
              {
                id: 'policy',
                icon: ShieldCheck,
                label: t.youtube.isolatedLabel,
                title: t.youtube.isolatedBadge,
                description: t.youtube.policyNotice,
              },
              ...(noticeText
                ? [
                    {
                      id: 'source',
                      icon: Youtube,
                      label: t.youtube.noticeLabel,
                      title: noticeText,
                      description: t.youtube.exploreDesc,
                    },
                  ]
                : []),
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" asChild>
            <a href={youtubeMusicExternalUrl(videoId)} target="_blank" rel="noopener noreferrer">
              <Music className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.youtube.openOnYoutubeMusic}</span>
            </a>
          </Button>
          <Button
            size="sm"
            variant={isBookmarked ? 'secondary' : 'outline'}
            onClick={() => void handleToggleBookmark()}
            disabled={!video}
          >
            {isBookmarked ? (
              <BookmarkCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            ) : (
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isBookmarked ? t.youtube.saved : t.youtube.saveLink}</span>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <a href={youtubeExternalUrl(videoId)} target="_blank" rel="noopener noreferrer">
              <span>{t.youtube.openInYoutube}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 2xl:gap-6">
        <div className="lg:col-span-7 xl:col-span-8 space-y-3 min-w-0">
          {video?.embeddable === false && (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 p-4 text-xs text-muted-foreground">
                <span>{t.youtube.notEmbeddableDesc}</span>
                <Button size="sm" variant="outline" asChild>
                  <a href={youtubeExternalUrl(videoId)} target="_blank" rel="noopener noreferrer">
                    <span>{t.youtube.openInYoutube}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </CardContent>
            </Card>
          )}
          {/* Player surface is rendered by PlayerHost above this section. */}
          {madeForKids && (
            <p className="text-xs text-muted-foreground">{t.youtube.madeForKidsNotice}</p>
          )}

          <div className="rounded-[12px] border border-border bg-card p-4 space-y-2">
            <h1 className="text-base md:text-lg font-semibold text-foreground break-words">
              {video?.title || `YouTube Video (${videoId})`}
            </h1>
            <p className="text-xs text-muted-foreground">
              {meta}
              {duration && ` · ${duration}`}
            </p>
            {video?.description && (
              <p className="whitespace-pre-line break-words text-xs leading-relaxed text-muted-foreground pt-1">
                {video.description}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 space-y-2.5 min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t.youtube.moreVideos}</h2>
          {relatedItems.length === 0 ? (
            <EmptyState icon={Youtube} title={t.youtube.emptyTitle} description={t.youtube.emptyDesc} />
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {relatedItems.map((item) => (
                <YouTubeVideoRow key={item.videoId} video={item} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
