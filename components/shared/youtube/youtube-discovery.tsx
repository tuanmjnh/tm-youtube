'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Loader2, ShieldCheck, Sparkles, Youtube } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/empty-state';
import { YouTubeCategoryChips } from '@/components/shared/youtube/youtube-category-chips';
import { YouTubeNoticeBadges } from '@/components/shared/youtube/youtube-notice-badges';
import { YouTubeResultsSkeleton } from '@/components/shared/youtube/youtube-results-skeleton';
import { YouTubeSearchAutocomplete } from '@/components/shared/youtube/youtube-search-autocomplete';
import { YouTubeVideoCard } from '@/components/shared/youtube/youtube-video-card';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import type {
  YouTubeCategoriesResponse,
  YouTubeSearchResponse,
} from '@/modules/youtube/domain/types';
import { YOUTUBE_REGION_BY_LOCALE } from '@/modules/youtube/utils/youtubeFormat';
import { triggerYouTubeVideoSelection } from '@/modules/youtube/utils/selectYouTubeVideo';
import { useT } from '@/stores/preferences-store';

const PAGE_SIZE = 20;

function YouTubeDiscoveryInner({ leading }: { leading?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t, locale } = useT();
  const regionCode = YOUTUBE_REGION_BY_LOCALE[locale];
  const initialQ = searchParams.get('q') ?? '';
  const [inputValue, setInputValue] = React.useState(initialQ);
  const [categoryId, setCategoryId] = React.useState<string | null>(null);

  // URL is the source of truth, so browser Back/Forward between `/` and `/?q=` stays in step.
  const activeQuery = searchParams.get('q')?.trim() ?? '';
  const [syncedQuery, setSyncedQuery] = React.useState(initialQ);
  if (syncedQuery !== activeQuery) {
    setSyncedQuery(activeQuery);
    setInputValue(activeQuery);
  }

  const { data: categories } = useQuery<YouTubeCategoriesResponse>({
    queryKey: ['youtube-categories', regionCode],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/youtube/categories?regionCode=${regionCode}`, { signal });
      if (!res.ok) throw new Error('Failed to load YouTube categories');
      return res.json();
    },
    staleTime: 60 * 60_000,
    retry: 0,
  });

  const isSearch = activeQuery.length > 0;
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery<YouTubeSearchResponse>({
      queryKey: ['youtube-feed', isSearch ? activeQuery : 'home', categoryId, regionCode],
      initialPageParam: undefined as string | undefined,
      queryFn: async ({ pageParam, signal }) => {
        const params = new URLSearchParams({ regionCode, maxResults: String(PAGE_SIZE) });
        if (categoryId) params.set('videoCategoryId', categoryId);
        if (typeof pageParam === 'string') params.set('pageToken', pageParam);
        const endpoint = isSearch ? '/api/youtube/search' : '/api/youtube/home';
        if (isSearch) params.set('q', activeQuery);
        const res = await fetch(`${endpoint}?${params.toString()}`, { signal });
        if (!res.ok) throw new Error('Failed to load YouTube results');
        return res.json();
      },
      getNextPageParam: (lastPage) => lastPage.nextPageToken,
    });

  const items = React.useMemo(
    () => data?.pages.flatMap((page) => page.items) ?? [],
    [data]
  );
  const firstPage = data?.pages[0];

  const selectVideoId = (id: string, meta?: { title?: string; thumbnailUrl?: string; channelTitle?: string }) => {
    triggerYouTubeVideoSelection({
      videoId: id,
      title: meta?.title ?? `YouTube Video (${id})`,
      thumbnailUrl: meta?.thumbnailUrl ?? '',
      channelTitle: meta?.channelTitle ?? 'YouTube',
    });
    // Keep the active search/filter in the URL; `?v=` alone would drop `q`.
    const next = new URLSearchParams(searchParams.toString());
    next.set('v', id);
    next.delete('pageToken');
    router.push(`/?${next.toString()}`, { scroll: false });
  };

  const handleSubmit = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setInputValue('');
      router.replace(pathname);
      return;
    }

    const parsed = parseYouTubeUrl(trimmed);
    if (parsed?.videoId) {
      selectVideoId(parsed.videoId);
      return;
    }
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
      selectVideoId(trimmed);
      return;
    }
    if (/^https?:\/\//i.test(trimmed)) {
      router.push(`/downloads?url=${encodeURIComponent(trimmed)}`);
      return;
    }
    setInputValue(trimmed);
    router.replace(`${pathname}?q=${encodeURIComponent(trimmed)}`);
  };

  const noticeText = firstPage?.notice
    ? firstPage.errorCode === 'YOUTUBE_API_KEY_MISSING'
      ? t.youtube.noticeApiKeyMissing
      : t.youtube.noticeCuratedFallback
    : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            {t.youtube.title}
          </h1>
          <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
            {t.youtube.subtitle}
          </p>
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

      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit(inputValue);
        }}
        role="search"
      >
        <YouTubeSearchAutocomplete
          value={inputValue}
          onValueChange={setInputValue}
          onSubmit={handleSubmit}
          onSelectVideo={(video) => selectVideoId(video.videoId, video)}
          regionCode={regionCode}
        />
      </form>

      <YouTubeCategoryChips
        categories={categories?.items ?? []}
        selectedId={categoryId}
        onSelect={(id) => setCategoryId(id)}
        allLabel={t.youtube.categoryAll}
      />

      {leading}

      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            {isSearch
              ? `${t.youtube.resultsFor} “${activeQuery}”`
              : t.youtube.exploreHeading}
          </h2>
          {!isSearch && (
            <p className="text-[11px] text-muted-foreground">{t.youtube.exploreDesc}</p>
          )}
        </div>
      </div>

      {isLoading ? (
        <YouTubeResultsSkeleton count={8} />
      ) : error ? (
        <EmptyState icon={Youtube} title={t.youtube.errorTitle} description={t.youtube.errorDesc} />
      ) : items.length === 0 ? (
        <EmptyState icon={Youtube} title={t.youtube.emptyTitle} description={t.youtube.emptyDesc} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 2xl:gap-4">
            {items.map((video) => (
              <YouTubeVideoCard key={video.videoId} video={video} />
            ))}
          </div>

          {hasNextPage && (
            <div className="flex justify-center pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>{isFetchingNextPage ? t.youtube.loadingMore : t.youtube.loadMore}</span>
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function YouTubeDiscovery({ leading }: { leading?: React.ReactNode }) {
  return (
    <React.Suspense
      fallback={<div className="p-4 text-xs text-muted-foreground">Loading YouTube viewer...</div>}
    >
      <YouTubeDiscoveryInner leading={leading} />
    </React.Suspense>
  );
}
