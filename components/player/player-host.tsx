'use client';

import * as React from 'react';
import { Film, Loader2, Play, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { createDirectAudioAdapter } from '@/modules/player/adapters/directAudioAdapter';
import { createHtmlVideoAdapter } from '@/modules/player/adapters/htmlVideoAdapter';
import { createYouTubeIframeAdapter } from '@/modules/player/adapters/youtubeIframeAdapter';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';

let registered = false;

function registerFactoriesOnce() {
  if (registered) return;
  registered = true;
  playerCoordinator.registerAdapterFactory('audio', createDirectAudioAdapter);
  playerCoordinator.registerAdapterFactory('video', createHtmlVideoAdapter);
  playerCoordinator.registerAdapterFactory('youtube-embed', createYouTubeIframeAdapter);
}

/**
 * Mounted once in the app shell. Registers the three engines and hosts the visible
 * player surface. The host div stays in the DOM (hidden) so a select can always attach;
 * audio renders no chrome here because the service owns its element and the dock
 * renders the unified controls.
 */
export function PlayerHost() {
  const { t } = useT();
  const hostRef = React.useRef<HTMLDivElement>(null);
  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const currentSource = usePlayerStore((s) => s.currentSource);
  const status = usePlayerStore((s) => s.status);
  const lastError = usePlayerStore((s) => s.lastError);

  React.useEffect(() => {
    registerFactoriesOnce();
    playerCoordinator.setHostElement(hostRef.current);
    audioPlaybackService.setRestoreHandler((track) => {
      void playerCoordinator.selectSource(
        { kind: 'audio', id: track.id, track, resumePosition: true },
        { origin: 'restore', autoplay: false, resumePosition: true }
      );
    });
    return () => {
      audioPlaybackService.setRestoreHandler(null);
      playerCoordinator.setHostElement(null);
    };
  }, []);

  const visible = sourceKind === 'youtube-embed' || sourceKind === 'video';
  const hasNotice = status === 'blocked' || (status === 'error' && Boolean(lastError));
  const videoTitle =
    currentSource?.kind === 'video' ? currentSource.target.title : null;

  return (
    <div className={visible || hasNotice ? 'w-full pb-4 space-y-2' : 'hidden'}>
      {sourceKind === 'video' && (
        <div className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Film className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-xs font-medium text-foreground">
              {videoTitle || t.player.localVideo}
            </span>
          </div>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => playerCoordinator.stopPlayback()}
            aria-label={t.player.close}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.player.close}</span>
          </Button>
        </div>
      )}

      {status === 'blocked' && (
        <div className="flex items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          <span>{t.player.playbackBlocked}</span>
          <Button
            size="xs"
            onClick={() => void playerCoordinator.play()}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span>{t.player.play}</span>
          </Button>
        </div>
      )}

      {status === 'error' && lastError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{lastError}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {currentSource && (
              <Button
                size="xs"
                variant="outline"
                onClick={() =>
                  void playerCoordinator.selectSource(currentSource, {
                    autoplay: true,
                    origin: 'user-action',
                    force: true,
                  })
                }
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>{t.player.retry}</span>
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => playerCoordinator.stopPlayback()}
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>{t.player.close}</span>
            </Button>
          </div>
        </div>
      )}

      <div className="relative">
        {visible && status === 'loading' && (
          <div className="pointer-events-none absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-[6px] border border-white/15 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            <span>{t.player.loadingPlayer}</span>
          </div>
        )}
        <div
          ref={hostRef}
          className={
            visible
              ? 'w-full overflow-hidden rounded-[12px] border border-border bg-black'
              : 'hidden'
          }
        />
      </div>
    </div>
  );
}
