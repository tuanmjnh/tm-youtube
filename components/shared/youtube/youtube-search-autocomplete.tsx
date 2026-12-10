'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, Loader2, Search, X } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { YouTubeSuggestResponse, YouTubeVideoItem } from '@/modules/youtube/domain/types';
import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import {
  addYouTubeSearchQuery,
  clearYouTubeSearchHistory,
  getRecentYouTubeSearches,
} from '@/modules/youtube/services/youtubeLibraryService';
import { useT } from '@/stores/preferences-store';
import { YouTubeVideoRow } from './youtube-video-row';

type SuggestionItem =
  | { kind: 'query'; id: string; label: string }
  | { kind: 'recent'; id: string; label: string }
  | { kind: 'video'; id: string; video: YouTubeVideoItem };

const DEBOUNCE_MS = 350;

export function YouTubeSearchAutocomplete({
  value,
  onValueChange,
  onSubmit,
  onSelectVideo,
  regionCode,
  placeholder,
  autoFocus,
  className,
  inputId = 'youtube-search-input',
}: {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: (query: string) => void;
  onSelectVideo?: (video: YouTubeVideoItem) => void;
  regionCode: string;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  inputId?: string;
}) {
  const { t } = useT();
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [recent, setRecent] = React.useState<string[]>(() => getRecentYouTubeSearches());
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);
  const [debounced, setDebounced] = React.useState('');

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value.trim());
      setActiveIndex(-1);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value]);

  const { data, isFetching } = useQuery<YouTubeSuggestResponse>({
    queryKey: ['youtube-suggest', debounced, regionCode],
    queryFn: async ({ signal }) => {
      const res = await fetch(
        `/api/youtube/suggest?q=${encodeURIComponent(debounced)}&regionCode=${encodeURIComponent(regionCode)}`,
        { signal }
      );
      if (!res.ok) throw new Error('Failed to load suggestions');
      return res.json();
    },
    enabled:
      open &&
      debounced.length >= 2 &&
      !isYouTubeUrl(debounced) &&
      !/^[a-zA-Z0-9_-]{11}$/.test(debounced),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const items = React.useMemo<SuggestionItem[]>(() => {
    const query = value.trim();
    const list: SuggestionItem[] = [];
    if (query.length >= 2) {
      list.push({ kind: 'query', id: 'query', label: query });
    }
    for (const term of recent) {
      if (
        query.length >= 2 &&
        !term.toLowerCase().startsWith(query.toLowerCase())
      ) {
        continue;
      }
      if (term.toLowerCase() === query.toLowerCase()) continue;
      list.push({ kind: 'recent', id: `recent-${term.toLowerCase()}`, label: term });
    }
    for (const video of data?.videos ?? []) {
      list.push({ kind: 'video', id: `video-${video.videoId}`, video });
    }
    return list;
  }, [value, recent, data]);

  const submitQuery = (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setOpen(false);
    setRecent(addYouTubeSearchQuery(trimmed));
    onSubmit(trimmed);
  };

  const choose = (item: SuggestionItem) => {
    if (item.kind === 'video') {
      setOpen(false);
      if (onSelectVideo) onSelectVideo(item.video);
      else submitQuery(item.video.title);
      return;
    }
    onValueChange(item.label);
    submitQuery(item.label);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (items.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => (current + delta + items.length) % items.length);
      return;
    }
    if (event.key === 'Enter') {
      if (open && activeIndex >= 0 && items[activeIndex]) {
        event.preventDefault();
        choose(items[activeIndex]);
        return;
      }
      event.preventDefault();
      submitQuery(value);
      return;
    }
    if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const groupedRecents = items.filter((item) => item.kind === 'recent');
  const groupedVideos = items.filter((item) => item.kind === 'video');
  const queryItem = items.find((item) => item.kind === 'query');
  const optionIndex = (item: SuggestionItem) => items.findIndex((entry) => entry.id === item.id);
  const showPanel = open && (value.trim().length > 0 || recent.length > 0);
  const noResults =
    open &&
    value.trim().length >= 2 &&
    !isFetching &&
    groupedVideos.length === 0 &&
    groupedRecents.length === 0;

  return (
    <div
      className={cn('relative', className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <Search
        className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        id={inputId}
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => {
          onValueChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setOpen(true);
          setRecent(getRecentYouTubeSearches());
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder ?? t.youtube.searchPlaceholder}
        aria-label={placeholder ?? t.youtube.searchPlaceholder}
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={`${inputId}-listbox`}
        aria-autocomplete="list"
        aria-activedescendant={
          activeIndex >= 0 && items[activeIndex] ? `${inputId}-option-${activeIndex}` : undefined
        }
        className="pr-9 pl-8"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onValueChange('');
            setOpen(true);
          }}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-[4px] p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      {showPanel && (
        <div
          id={`${inputId}-listbox`}
          role="listbox"
          aria-label={t.youtube.searchPlaceholder}
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-[min(60dvh,440px)] overflow-y-auto rounded-[10px] border border-border bg-card p-1.5 shadow-lg"
        >
          {queryItem && (
            <div className="mb-1">
              <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {t.youtube.searchSuggestions}
              </p>
              <button
                type="button"
                id={`${inputId}-option-${optionIndex(queryItem)}`}
                role="option"
                aria-selected={activeIndex === optionIndex(queryItem)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(queryItem)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-xs',
                  activeIndex === optionIndex(queryItem) ? 'bg-accent text-foreground' : 'hover:bg-accent/60'
                )}
              >
                <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{queryItem.label}</span>
              </button>
            </div>
          )}

          {groupedRecents.length > 0 && (
            <div className="mb-1">
              <div className="flex items-center justify-between px-2 py-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {t.youtube.recentSearches}
                </p>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setConfirmClearOpen(true)}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {t.youtube.clearHistory}
                </button>
              </div>
              <ul>
                {groupedRecents.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      id={`${inputId}-option-${optionIndex(item)}`}
                      role="option"
                      aria-selected={activeIndex === optionIndex(item)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(item)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-xs',
                        activeIndex === optionIndex(item) ? 'bg-accent text-foreground' : 'hover:bg-accent/60'
                      )}
                    >
                      <History className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(groupedVideos.length > 0 || isFetching) && (
            <div>
              <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {t.youtube.matchingVideos}
              </p>
              {isFetching && groupedVideos.length === 0 && (
                <p className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{t.youtube.loadingMore}</span>
                </p>
              )}
              <ul>
                {groupedVideos.map((item) => (
                  <li key={item.id}>
                    <div
                      id={`${inputId}-option-${optionIndex(item)}`}
                      role="option"
                      aria-selected={activeIndex === optionIndex(item)}
                      className={cn('rounded-[8px]', activeIndex === optionIndex(item) && 'ring-1 ring-primary')}
                    >
                      <YouTubeVideoRow
                        video={item.video}
                        showActions={false}
                        onSelect={() => {
                          setOpen(false);
                          setActiveIndex(-1);
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {noResults && (
            <p className="px-2 py-2 text-xs text-muted-foreground">{t.youtube.noSuggestions}</p>
          )}
        </div>
      )}

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.youtube.clearHistoryTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.youtube.clearHistoryDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.youtube.cancel}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                clearYouTubeSearchHistory();
                setRecent([]);
                setOpen(false);
              }}
            >
              {t.youtube.confirmClear}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
