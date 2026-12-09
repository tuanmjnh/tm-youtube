'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  Download,
  FolderOpen,
  Home,
  LayoutGrid,
  Music,
  Play,
  Search,
  Settings,
  Youtube,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Artwork } from '@/components/shared/artwork';
import type { YouTubeSuggestResponse } from '@/modules/youtube/domain/types';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { youtubeWatchHref } from '@/modules/youtube/utils/youtubeFormat';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

const SUGGEST_DEBOUNCE_MS = 300;

export function CommandPalette() {
  const router = useRouter();
  const open = useUiStore((s) => s.commandOpen);
  const setOpen = useUiStore((s) => s.setCommandOpen);
  const { t, locale } = useT();
  const [query, setQuery] = React.useState('');
  const [debounced, setDebounced] = React.useState('');

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), SUGGEST_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const trimmed = debounced;
  const isDirectVideo = Boolean(parseYouTubeUrl(trimmed)?.videoId) || /^[a-zA-Z0-9_-]{11}$/.test(trimmed);

  // The header search must find videos, not just app routes.
  const { data: videoData, isFetching } = useQuery<YouTubeSuggestResponse>({
    queryKey: ['youtube-suggest-palette', trimmed],
    queryFn: async ({ signal }) => {
      const res = await fetch(
        `/api/youtube/suggest?q=${encodeURIComponent(trimmed)}&regionCode=${encodeURIComponent(
          locale === 'vi' ? 'VN' : 'US'
        )}`,
        { signal }
      );
      if (!res.ok) throw new Error('Failed to load YouTube suggestions');
      return res.json();
    },
    enabled: open && trimmed.length >= 2 && !isDirectVideo,
    staleTime: 5 * 60_000,
    retry: 0,
  });

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useUiStore.getState().commandOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOpen]);

  const navigate = (href: string) => {
    setOpen(false);
    setQuery('');
    router.push(href);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="p-0 max-w-lg" showClose={false}>
        <DialogTitle className="sr-only">Quick navigation and commands</DialogTitle>
        <Command className="flex flex-col overflow-hidden rounded-[12px] bg-card text-foreground">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder={t.header.searchPlaceholder}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden sm:inline-flex items-center rounded-[4px] border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>
          <Command.List className="max-h-72 overflow-y-auto p-1.5">
            <Command.Empty className="py-6 text-center text-xs text-muted-foreground">
              No matching command.
            </Command.Empty>
            <Command.Group heading={t.nav.workspace} className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
              <Command.Item
                onSelect={() => navigate('/')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <Home className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.home}</span>
              </Command.Item>
              <Command.Item
                onSelect={() => navigate('/workspace')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <LayoutGrid className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.dashboard}</span>
              </Command.Item>
              <Command.Item
                onSelect={() => navigate('/youtube')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <Youtube className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.explore}</span>
              </Command.Item>
              <Command.Item
                onSelect={() => navigate('/music')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <Music className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.music}</span>
              </Command.Item>
              <Command.Item
                onSelect={() => navigate('/downloads')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <Download className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.downloads}</span>
              </Command.Item>
              <Command.Item
                onSelect={() => navigate('/library')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <FolderOpen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.library}</span>
              </Command.Item>
              <Command.Item
                onSelect={() => navigate('/settings')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.settings}</span>
              </Command.Item>
            </Command.Group>
            {trimmed.length > 1 && (() => {
              const ytMatch = parseYouTubeUrl(trimmed);
              const isHttp = trimmed.startsWith('http://') || trimmed.startsWith('https://');
              const videos = videoData?.videos ?? [];
              return (
                <Command.Group heading="Quick Actions" className="mt-1 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                  {ytMatch?.videoId ? (
                    <Command.Item
                      value={`youtube-watch-${trimmed}`}
                      keywords={[trimmed]}
                      onSelect={() => navigate(`/youtube/watch/${encodeURIComponent(ytMatch.videoId!)}`)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
                    >
                      <Youtube className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span className="truncate">{t.youtube.watch} (YouTube)</span>
                    </Command.Item>
                  ) : (
                    <Command.Item
                      value={`youtube-search-${trimmed}`}
                      keywords={[trimmed]}
                      onSelect={() => navigate(`/youtube?q=${encodeURIComponent(trimmed)}`)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
                    >
                      <Youtube className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span className="truncate">YouTube: “{trimmed}”</span>
                    </Command.Item>
                  )}
                  {isHttp && !ytMatch && (
                    <Command.Item
                      value={`inspect-url-${trimmed}`}
                      keywords={[trimmed]}
                      onSelect={() => navigate(`/downloads?url=${encodeURIComponent(trimmed)}`)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
                    >
                      <Download className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span className="truncate">{t.home.inspectUrl}</span>
                    </Command.Item>
                  )}
                </Command.Group>
              );
            })()}
            {(isFetching || (videoData?.videos?.length ?? 0) > 0) && trimmed.length > 1 && !isDirectVideo && (
              <Command.Group heading={t.youtube.matchingVideos} className="mt-1 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                {isFetching && (videoData?.videos?.length ?? 0) === 0 && (
                  <p className="px-2 py-2 text-xs text-muted-foreground">{t.youtube.loadingMore}</p>
                )}
                {(videoData?.videos ?? []).map((video) => (
                  <Command.Item
                    key={video.videoId}
                    value={`${video.videoId} ${video.title} ${video.channelTitle}`}
                    keywords={[trimmed]}
                    onSelect={() => navigate(youtubeWatchHref(video.videoId))}
                    className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
                  >
                    <Artwork
                      src={video.thumbnailUrl}
                      alt={video.title}
                      kind="youtube"
                      aspectRatio="video"
                      className="w-14 shrink-0 rounded-[4px]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-[12px] font-medium">{video.title}</span>
                      <span className="line-clamp-1 block text-[11px] text-muted-foreground">
                        {video.channelTitle}
                      </span>
                    </span>
                    <Play className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
