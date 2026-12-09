'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Music,
  ShieldCheck,
  Youtube,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  toggleYouTubeBookmark,
} from '@/modules/youtube/services/youtubeLibraryService';
import {
  formatUploadDate,
  formatViewCount,
  videoDurationLabel,
  youtubeEmbedUrl,
  youtubeExternalUrl,
  youtubeMusicExternalUrl,
} from '@/modules/youtube/utils/youtubeFormat';
import { findCuratedVideo, OFFICIAL_CURATED_YOUTUBE_VIDEOS } from '@/modules/youtube/services/youtubeCatalog';
import { useT } from '@/stores/preferences-store';

export default function YouTubeWatchPage() {
  const params = useParams<{ videoId: string }>();
  const { t, locale } = useT();
  const rawVideoId = decodeURIComponent(params.videoId || '');
  const safeVideoId = /^[a-zA-Z0-9_-]{4,64}$/.test(rawVideoId) ? rawVideoId : '';

  const [isBookmarked, setIsBookmarked] = React.useState(false);

  const { data: videoData } = useQuery<YouTubeVideoResponse>({
    queryKey: ['youtube-video', safeVideoId],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/youtube/video/${encodeURIComponent(safeVideoId)}`, { signal });
      if (!res.ok) throw new Error('Failed to load video metadata');
      return res.json();
    },
    enabled: Boolean(safeVideoId),
    staleTime: 10 * 60_000,
    retry: 0,
  });

  const video = videoData?.item ?? (safeVideoId ? findCuratedVideo(safeVideoId) : undefined);
  const channelTitle = video?.channelTitle;

  const { data: relatedData } = useQuery<YouTubeSearchResponse>({
    queryKey: ['youtube-related', safeVideoId, channelTitle],
    queryFn: async ({ signal }) => {
      const q = encodeURIComponent(channelTitle ?? safeVideoId);
      const res = await fetch(`/api/youtube/search?q=${q}&maxResults=10`, { signal });
      if (!res.ok) throw new Error('Failed to load related videos');
      return res.json();
    },
    enabled: Boolean(channelTitle),
    staleTime: 10 * 60_000,
    retry: 0,
  });

  React.useEffect(() => {
    if (!safeVideoId) return;
    let active = true;
    void isYouTubeBookmarked(safeVideoId).then((value) => {
      if (active) setIsBookmarked(value);
    });
    return () => {
      active = false;
    };
  }, [safeVideoId]);

  const madeForKids = video?.madeForKids === true;

  React.useEffect(() => {
    // Made for Kids videos stay out of local history (policy: no tracking for child-directed content).
    if (safeVideoId && !madeForKids) recordYouTubeWatch(safeVideoId);
  }, [safeVideoId, madeForKids]);

  if (!safeVideoId) {
    return (
      <div className="space-y-4">
        <Button size="sm" variant="outline" asChild>
          <Link href="/youtube">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.youtube.backToYoutube}</span>
          </Link>
        </Button>
        <Card>
          <CardHeader>
            <CardTitle>{t.youtube.unavailableTitle}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.youtube.unavailableDesc}
          </CardContent>
        </Card>
      </div>
    );
  }

  const duration = video ? videoDurationLabel(video) : undefined;
  const views = formatViewCount(video?.viewCount, locale);
  const uploaded = formatUploadDate(video?.publishedAt, locale);
  const meta = video
    ? [video.channelTitle, views ? `${views} ${t.youtube.views}` : null, uploaded]
        .filter(Boolean)
        .join(' · ')
    : `Video ID: ${safeVideoId}`;
  const embedUrl = youtubeEmbedUrl(safeVideoId, { madeForKids });

  const related = (relatedData?.items ?? [])
    .filter((item) => item.videoId !== safeVideoId)
    .slice(0, 6);
  // Curated fallback list when the API is unavailable or related search returns only this video.
  const relatedFallback =
    related.length === 0
      ? OFFICIAL_CURATED_YOUTUBE_VIDEOS.filter((item) => item.videoId !== safeVideoId)
      : [];
  const relatedItems = related.length > 0 ? related : relatedFallback;

  const handleToggleBookmark = async () => {
    if (!video) return;
    const next = await toggleYouTubeBookmark(video);
    setIsBookmarked(next);
    toast.success(next ? t.youtube.saved : t.youtube.removed);
  };

  const noticeText = videoData?.notice
    ? videoData.errorCode === 'YOUTUBE_API_KEY_MISSING'
      ? t.youtube.noticeApiKeyMissing
      : videoData.errorCode === 'YOUTUBE_VIDEO_UNAVAILABLE'
        ? t.youtube.noticeVideoUnavailable
        : t.youtube.noticeCuratedFallback
    : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/youtube">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.youtube.backToYoutube}</span>
            </Link>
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

        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" asChild>
            <a href={youtubeMusicExternalUrl(safeVideoId)} target="_blank" rel="noopener noreferrer">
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
            <a href={youtubeExternalUrl(safeVideoId)} target="_blank" rel="noopener noreferrer">
              <span>{t.youtube.openInYoutube}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Official visible YouTube Embedded Player: no glass overlays, no extraction controls. */}
        <div className="lg:col-span-8 space-y-3">
          {video?.embeddable === false ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 p-4 text-xs text-muted-foreground">
                <span>{t.youtube.notEmbeddableDesc}</span>
                <Button size="sm" variant="outline" asChild>
                  <a href={youtubeExternalUrl(safeVideoId)} target="_blank" rel="noopener noreferrer">
                    <span>{t.youtube.openInYoutube}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="aspect-video min-h-[200px] min-w-[200px] w-full overflow-hidden rounded-[12px] border border-border bg-black">
              <iframe
                src={embedUrl}
                title={video?.title || `YouTube video ${safeVideoId}`}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
          )}
          {madeForKids && (
            <p className="text-xs text-muted-foreground">{t.youtube.madeForKidsNotice}</p>
          )}

          <div className="rounded-[12px] border border-border bg-card p-4 space-y-2">
            <h1 className="text-base md:text-lg font-semibold text-foreground">
              {video?.title || `YouTube Video (${safeVideoId})`}
            </h1>
            <p className="text-xs text-muted-foreground">
              {meta}
              {duration && ` · ${duration}`}
            </p>
            {video?.description && (
              <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground pt-1">
                {video.description}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">{t.youtube.moreVideos}</h2>
          {relatedItems.length === 0 ? (
            <EmptyState icon={Youtube} title={t.youtube.emptyTitle} description={t.youtube.emptyDesc} />
          ) : (
            <div className="space-y-2">
              {relatedItems.map((item) => (
                <YouTubeVideoRow key={item.videoId} video={item} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
