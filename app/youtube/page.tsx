'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Play, Search, ShieldCheck, Youtube } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Artwork } from '@/components/shared/artwork';
import { EmptyState } from '@/components/shared/empty-state';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import type { YouTubeSearchResponse } from '@/modules/youtube/services/youtubeCatalog';
import { useT } from '@/stores/preferences-store';

function YouTubeDiscoveryInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useT();
  const initialQ = searchParams.get('q') ?? '';
  const [inputValue, setInputValue] = React.useState(initialQ);
  const [activeQuery, setActiveQuery] = React.useState(initialQ);

  const { data, isLoading, error } = useQuery<YouTubeSearchResponse>({
    queryKey: ['youtube-search', activeQuery],
    queryFn: async () => {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(activeQuery)}`);
      if (!res.ok) throw new Error('Failed to load YouTube results');
      return res.json();
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = inputValue.trim();
    if (!val) {
      setActiveQuery('');
      return;
    }

    const parsed = parseYouTubeUrl(val);
    if (parsed?.videoId) {
      router.push(`/youtube/watch/${encodeURIComponent(parsed.videoId)}`);
      return;
    }
    if (/^[a-zA-Z0-9_-]{11}$/.test(val)) {
      router.push(`/youtube/watch/${encodeURIComponent(val)}`);
      return;
    }
    setActiveQuery(val);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            {t.youtube.title}
          </h1>
          <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
            {t.youtube.subtitle}
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-[6px] border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>{t.youtube.isolatedBadge}</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={t.youtube.searchPlaceholder}
            aria-label={t.youtube.searchPlaceholder}
            className="pl-8"
          />
        </div>
        <Button type="submit">
          <Youtube className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.youtube.searchWatch}</span>
        </Button>
      </form>

      {data?.notice && (
        <div className="rounded-[8px] border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          {data.notice}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-[12px] border border-border bg-card p-3 space-y-2.5 animate-pulse"
            >
              <div className="aspect-video w-full rounded-[8px] bg-muted" />
              <div className="h-4 w-3/4 rounded bg-muted" />
              <div className="h-3 w-1/2 rounded bg-muted" />
            </div>
          ))}
        </div>
      ) : error ? (
        <EmptyState
          icon={Youtube}
          title={t.youtube.errorTitle}
          description={t.youtube.errorDesc}
        />
      ) : !data?.items.length ? (
        <EmptyState
          icon={Youtube}
          title={t.youtube.emptyTitle}
          description={t.youtube.emptyDesc}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.map((video) => (
            <div
              key={video.videoId}
              className="group flex flex-col overflow-hidden rounded-[12px] border border-border bg-card transition-colors hover:border-foreground/25"
            >
              <Link
                href={`/youtube/watch/${encodeURIComponent(video.videoId)}`}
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
                  {video.durationLabel && (
                    <span className="absolute bottom-2 right-2 rounded-[4px] bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                      {video.durationLabel}
                    </span>
                  )}
                </Artwork>
              </Link>

              <div className="flex flex-1 flex-col justify-between p-3 gap-3">
                <div>
                  <Link
                    href={`/youtube/watch/${encodeURIComponent(video.videoId)}`}
                    className="line-clamp-2 text-[13px] font-semibold leading-snug text-foreground hover:text-primary transition-colors"
                  >
                    {video.title}
                  </Link>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {video.channelTitle} · {video.publishedAt}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border">
                  <Button size="xs" asChild>
                    <Link href={`/youtube/watch/${encodeURIComponent(video.videoId)}`}>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>{t.youtube.watch}</span>
                    </Link>
                  </Button>
                  <Button size="xs" variant="ghost" asChild>
                    <a
                      href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>YouTube</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function YouTubePage() {
  return (
    <React.Suspense fallback={<div className="p-4 text-xs text-muted-foreground">Loading YouTube viewer...</div>}>
      <YouTubeDiscoveryInner />
    </React.Suspense>
  );
}
