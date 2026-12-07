'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  Download,
  FolderOpen,
  Home,
  Music,
  Search,
  Settings,
  Youtube,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

export function CommandPalette() {
  const router = useRouter();
  const open = useUiStore((s) => s.commandOpen);
  const setOpen = useUiStore((s) => s.setCommandOpen);
  const { t } = useT();
  const [query, setQuery] = React.useState('');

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
                onSelect={() => navigate('/youtube')}
                className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-foreground aria-selected:bg-accent"
              >
                <Youtube className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t.nav.youtube}</span>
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
            {query.trim().length > 1 && (() => {
              const trimmed = query.trim();
              const ytMatch = parseYouTubeUrl(trimmed);
              const isHttp = trimmed.startsWith('http://') || trimmed.startsWith('https://');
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
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
