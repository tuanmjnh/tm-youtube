'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Download, ExternalLink, Loader2, Music, Play, ShieldCheck, Youtube } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Artwork } from '@/components/shared/artwork';
import { EmptyState } from '@/components/shared/empty-state';
import { YouTubeNoticeBadges } from '@/components/shared/youtube/youtube-notice-badges';
import { YouTubeSearchAutocomplete } from '@/components/shared/youtube/youtube-search-autocomplete';
import { YouTubeVideoRow } from '@/components/shared/youtube/youtube-video-row';
import type {
  YouTubeSearchResponse,
  YouTubeVideoResponse,
} from '@/modules/youtube/domain/types';
import { findCuratedVideo } from '@/modules/youtube/services/youtubeCatalog';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import {
  createDownloadJob,
  startDownload,
} from '@/modules/downloader/transfer/transferManager';
import {
  YOUTUBE_REGION_BY_LOCALE,
  youtubeExternalUrl,
  youtubeMusicExternalUrl,
  youtubeWatchHref,
} from '@/modules/youtube/utils/youtubeFormat';
import { useT } from '@/stores/preferences-store';

export function YouTubeMusicSearch({
  initialVideoId,
}: {
  initialVideoId?: string;
}) {
  const router = useRouter();
  const { t, locale } = useT();
  const regionCode = YOUTUBE_REGION_BY_LOCALE[locale];
  const [inputValue, setInputValue] = React.useState('');
  const [activeQuery, setActiveQuery] = React.useState('');

  const { data: pinnedData } = useQuery<YouTubeVideoResponse>({
    queryKey: ['youtube-music-pinned', initialVideoId, regionCode],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/youtube/video/${encodeURIComponent(initialVideoId!)}`, {
        signal,
      });
      if (!res.ok) throw new Error('Failed to load pinned YouTube video');
      return res.json();
    },
    enabled: Boolean(initialVideoId),
    staleTime: 10 * 60_000,
    retry: 0,
  });

  const pinned = pinnedData?.item ?? (initialVideoId ? findCuratedVideo(initialVideoId) : undefined);

  const { data, isLoading, error } = useQuery<YouTubeSearchResponse>({
    queryKey: ['youtube-music-search', activeQuery, regionCode],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        q: activeQuery,
        regionCode,
        maxResults: '20',
        order: 'relevance',
        videoCategoryId: '10',
      });
      const res = await fetch(`/api/youtube/search?${params.toString()}`, { signal });
      if (!res.ok) throw new Error('Failed to load YouTube music results');
      return res.json();
    },
    enabled: activeQuery.length > 0,
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const items = data?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t.music.youtubeSearchTitle}</h2>
          <p className="text-[11px] text-muted-foreground">{t.music.youtubeSearchDesc}</p>
        </div>
        <YouTubeNoticeBadges
          items={[
            {
              id: 'policy',
              icon: ShieldCheck,
              label: t.youtube.isolatedLabel,
              title: t.youtube.isolatedBadge,
              description: t.youtube.policyNotice,
            },
            ...(data?.notice
              ? [
                  {
                    id: 'source',
                    icon: Youtube,
                    label: t.youtube.noticeLabel,
                    title:
                      data.errorCode === 'YOUTUBE_API_KEY_MISSING'
                        ? t.youtube.noticeApiKeyMissing
                        : t.youtube.noticeCuratedFallback,
                    description: t.youtube.exploreDesc,
                  },
                ]
              : []),
          ]}
        />
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setActiveQuery(inputValue.trim());
        }}
        role="search"
      >
        <YouTubeSearchAutocomplete
          inputId="youtube-music-search-input"
          value={inputValue}
          onValueChange={setInputValue}
          onSubmit={(value) => setActiveQuery(value.trim())}
          onSelectVideo={(video) => router.push(youtubeWatchHref(video.videoId))}
          regionCode={regionCode}
          placeholder={t.music.youtubeSearchPlaceholder}
        />
      </form>

      {pinned && !activeQuery && (
        <div className="flex items-center gap-3 rounded-[10px] border border-primary/40 bg-primary/5 p-3">
          <Artwork
            src={pinned.thumbnailUrl}
            alt={pinned.title}
            kind="youtube"
            aspectRatio="video"
            className="w-32 shrink-0 rounded-[6px]"
          >
            <span className="absolute inset-0 flex items-center justify-center">
              <Play className="h-6 w-6 text-white drop-shadow" aria-hidden="true" />
            </span>
          </Artwork>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[13px] font-medium text-foreground">{pinned.title}</p>
            <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
              {pinned.channelTitle}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Button size="xs" onClick={() => router.push(youtubeWatchHref(pinned.videoId))}>
                <Play className="h-3 w-3" aria-hidden="true" />
                <span>{t.youtube.watch}</span>
              </Button>
              <Button size="xs" variant="outline" asChild>
                <a
                  href={youtubeExternalUrl(pinned.videoId)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{t.youtube.openInYoutube}</span>
                </a>
              </Button>
            </div>
          </div>
        </div>
      )}

      {!activeQuery ? (
        pinned ? null : (
          <EmptyState
            icon={Music}
            title={t.music.youtubeSearchTitle}
            description={t.music.youtubeSearchDesc}
          />
        )
      ) : isLoading ? (
        <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{t.youtube.loading}</span>
        </div>
      ) : error ? (
        <EmptyState
          icon={Music}
          title={t.youtube.errorTitle}
          description={t.youtube.errorDesc}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Music}
          title={t.youtube.emptyTitle}
          description={t.youtube.emptyDesc}
        />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((video) => (
            <div key={video.videoId} className="flex items-stretch gap-2">
              <div className="min-w-0 flex-1">
                <YouTubeVideoRow video={video} />
              </div>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t.youtube.watch}
                onClick={() => router.push(youtubeWatchHref(video.videoId))}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <SaveAudioButton videoId={video.videoId} />
              <Button size="icon-sm" variant="ghost" asChild>
                <a
                  href={youtubeMusicExternalUrl(video.videoId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t.youtube.openOnYoutubeMusic}
                  title={t.youtube.openOnYoutubeMusic}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Saves the track as OPFS audio so it joins the Music library and plays with no
 * server round-trip afterwards.
 */
function SaveAudioButton({ videoId }: { videoId: string }) {
  const { t } = useT();
  const [busy, setBusy] = React.useState(false);

  const handleSave = async () => {
    setBusy(true);
    try {
      const descriptor = await inspectMediaSource(
        youtubeExternalUrl(videoId),
        new AbortController().signal
      );
      const audioFormats = descriptor.formats
        .filter((f) => f.audioCodec && !f.videoCodec)
        .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
      const format = audioFormats[0];
      if (!format) throw new Error(t.music.saveAudioUnavailable);

      const job = await createDownloadJob(descriptor, format);
      await startDownload(job.id, format.segmentUrls);
      toast.success(t.music.saveAudioQueued);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.music.saveAudioUnavailable);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={t.music.saveAudio}
      title={t.music.saveAudio}
      disabled={busy}
      onClick={() => void handleSave()}
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
      )}
    </Button>
  );
}
