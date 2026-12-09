'use client';

import * as React from 'react';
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
 * renders the controls.
 */
export function PlayerHost() {
  const { t } = useT();
  const hostRef = React.useRef<HTMLDivElement>(null);
  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const status = usePlayerStore((s) => s.status);
  const lastError = usePlayerStore((s) => s.lastError);

  React.useEffect(() => {
    registerFactoriesOnce();
    playerCoordinator.setHostElement(hostRef.current);
    return () => playerCoordinator.setHostElement(null);
  }, []);

  const visible = sourceKind === 'youtube-embed' || sourceKind === 'video';
  const hasNotice = status === 'blocked' || (status === 'error' && Boolean(lastError));

  return (
    <div className={visible || hasNotice ? 'w-full pb-4' : 'hidden'}>
      {status === 'blocked' && (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span>{t.player.playbackBlocked}</span>
          <button
            type="button"
            className="rounded-[6px] border border-border px-2 py-1 font-medium text-foreground"
            onClick={() => void playerCoordinator.togglePlayback()}
          >
            {t.player.play}
          </button>
        </div>
      )}
      {status === 'error' && lastError && (
        <p className="mb-2 text-xs text-destructive">{lastError}</p>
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
  );
}
