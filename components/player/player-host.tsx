'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Film, Headphones, Loader2, Play, RotateCcw, X, Youtube } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import type { NativePlaybackStateSnapshot } from '@/modules/platform/platformTypes';
import { createDirectAudioAdapter } from '@/modules/player/adapters/directAudioAdapter';
import { createHtmlVideoAdapter } from '@/modules/player/adapters/htmlVideoAdapter';
import { createYouTubeIframeAdapter } from '@/modules/player/adapters/youtubeIframeAdapter';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { capabilityFor } from '@/modules/player/domain/playbackSource';
import { triggerYouTubeListen } from '@/modules/youtube/utils/selectYouTubeVideo';
import { youtubeWatchHref } from '@/modules/youtube/utils/youtubeFormat';
import { db, type TrackRecord } from '@/storage/db/mediaDb';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';
import { registerVideoModalStopper } from '@/stores/ui-store';

let registered = false;

function registerFactoriesOnce() {
  if (registered) return;
  registered = true;
  playerCoordinator.registerAdapterFactory('audio', createDirectAudioAdapter);
  playerCoordinator.registerAdapterFactory('video', createHtmlVideoAdapter);
  playerCoordinator.registerAdapterFactory('youtube-embed', createYouTubeIframeAdapter);
}

async function applyNativePlaybackSnapshot(snap: NativePlaybackStateSnapshot): Promise<void> {
  const state = usePlayerStore.getState();
  if (state.sourceKind && state.sourceKind !== 'audio') {
    return;
  }

  let resolvedTrack =
    snap.activeItemId
      ? state.tracksById[snap.activeItemId] ?? (await db.tracks.get(snap.activeItemId).catch(() => undefined))
      : undefined;

  if (!resolvedTrack && snap.activeItemId) {
    resolvedTrack = {
      id: snap.activeItemId,
      title: snap.activeTitle || 'Audio Stream',
      artist: snap.activeArtist,
      artworkUrl: snap.activeArtworkUrl,
      sourceType: 'direct-audio',
      sourceProviderId: 'direct-http',
      rights: 'publisher-provided',
      durationSeconds: snap.durationSeconds || undefined,
      createdAt: Date.now(),
    };
  }

  const nextSource =
    resolvedTrack && snap.status !== 'idle'
      ? ({
          kind: 'audio',
          id: resolvedTrack.id,
          track: resolvedTrack,
          resumePosition: true,
        } as const)
      : state.currentSource;

  usePlayerStore.getState().patchState({
    ...(resolvedTrack ? { currentTrack: resolvedTrack } : {}),
    ...(nextSource ? { currentSource: nextSource } : {}),
    ...(snap.status !== 'idle'
      ? { sourceKind: 'audio', capabilities: capabilityFor('audio') }
      : {}),
    status: snap.status,
    positionSeconds: snap.positionSeconds,
    durationSeconds: snap.durationSeconds,
    volume: snap.volume,
    muted: snap.muted,
    ...(snap.queueIds.length > 0
      ? {
          queueIds: snap.queueIds,
          originalQueueIds: snap.queueIds,
          queueIndex: snap.queueIndex,
        }
      : {}),
    // Media3 is authoritative for repeat/shuffle while native playback is active.
    ...(snap.status !== 'idle'
      ? { repeat: snap.repeatMode ?? 'off', shuffle: Boolean(snap.shuffle) }
      : {}),
    lastError: snap.errorMessage ?? null,
  });
}

function PlayerHostHeader() {
  const { t } = useT();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [listening, setListening] = React.useState(false);

  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const currentSource = usePlayerStore((s) => s.currentSource);

  if (sourceKind === 'video' && currentSource?.kind === 'video') {
    const canListenAudioOnly =
      !currentSource.target.isHls &&
      Boolean(currentSource.target.opfsKey || currentSource.target.src);

    const handleSwitchLocalVideoToAudio = () => {
      if (!canListenAudioOnly) return;
      const track: TrackRecord = {
        id: `aud_${currentSource.id}`,
        title: currentSource.target.title || t.player.localVideo,
        artist: t.player.localVideo,
        mimeType: (currentSource.target.mimeType || 'audio/mp4').replace(/^video\//, 'audio/'),
        sourceType: currentSource.target.opfsKey ? 'opfs-file' : 'direct-audio',
        sourceProviderId: currentSource.target.opfsKey ? 'opfs-local' : 'direct-http',
        opfsKey: currentSource.target.opfsKey,
        url: currentSource.target.opfsKey ? undefined : currentSource.target.src,
        rights: 'user-owned',
        createdAt: Date.now(),
      };
      void playerCoordinator.selectTrack(track, [track], {
        autoplay: true,
        origin: 'user-action',
      });
    };

    return (
      <div className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate text-xs font-medium text-foreground">
            {currentSource.target.title || t.player.localVideo}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canListenAudioOnly && (
            <Button
              size="xs"
              variant="outline"
              onClick={handleSwitchLocalVideoToAudio}
              title={t.youtube.listenAudioOnly}
              aria-label={t.youtube.listenAudioOnly}
            >
              <Headphones className="h-3 w-3" aria-hidden="true" />
              <span>{t.youtube.listen}</span>
            </Button>
          )}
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
      </div>
    );
  }

  if (sourceKind === 'youtube-embed' && currentSource?.kind === 'youtube-embed') {
    const activeUrlVideoId = pathname === '/' ? searchParams.get('v') : null;
    if (activeUrlVideoId === currentSource.videoId) {
      return null;
    }

    const handleSwitchYoutubeToAudio = async () => {
      if (listening) return;
      setListening(true);
      try {
        await triggerYouTubeListen(
          {
            videoId: currentSource.videoId,
            title: currentSource.title,
            channelId: '',
            channelTitle: currentSource.channelTitle ?? 'YouTube',
            thumbnailUrl: currentSource.thumbnailUrl ?? '',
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

    return (
      <div className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3 py-2">
        <Link
          href={youtubeWatchHref(currentSource.videoId)}
          className="flex min-w-0 flex-1 items-center gap-2 hover:text-primary transition-colors"
          title={t.youtube.openTheater}
        >
          <Youtube className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate text-xs font-medium text-foreground">
            {currentSource.title}
          </span>
        </Link>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="xs"
            variant="outline"
            onClick={() => void handleSwitchYoutubeToAudio()}
            disabled={listening}
            title={t.youtube.listenAudioOnly}
            aria-label={t.youtube.listenAudioOnly}
          >
            {listening ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Headphones className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{t.youtube.listen}</span>
          </Button>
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
      </div>
    );
  }

  return null;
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
    let active = true;
    registerFactoriesOnce();
    playerCoordinator.setHostElement(hostRef.current);
    registerVideoModalStopper(() => playerCoordinator.stopPlayback());
    audioPlaybackService.setRestoreHandler((track) => {
      void playerCoordinator.selectSource(
        { kind: 'audio', id: track.id, track, resumePosition: true },
        { origin: 'restore', autoplay: false, resumePosition: true }
      );
    });
    audioPlaybackService.setTrackSwitchHandler((track) => {
      void playerCoordinator.selectTrack(track, undefined, {
        autoplay: true,
        origin: 'user-action',
      });
    });
    audioPlaybackService.setSeekHandler((seconds) => {
      playerCoordinator.seek(seconds);
    });

    const unsubNativePlayback = androidNativeBridge.subscribeEvent<NativePlaybackStateSnapshot>(
      'NATIVE_PLAYBACK_STATE',
      (snap) => {
        if (active) {
          void applyNativePlaybackSnapshot(snap);
        }
      }
    );

    void androidNativeBridge
      .initialize()
      .then(async (caps) => {
        if (!active || caps.platform !== 'android-native' || !caps.nativePlayback) return;
        const snap = await androidNativeBridge.getNativePlaybackState().catch(() => null);
        if (active && snap && snap.activeItemId && snap.status !== 'idle') {
          await applyNativePlaybackSnapshot(snap);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      unsubNativePlayback();
      registerVideoModalStopper(null);
      audioPlaybackService.setRestoreHandler(null);
      audioPlaybackService.setTrackSwitchHandler(null);
      audioPlaybackService.setSeekHandler(null);
      playerCoordinator.setHostElement(null);
    };
  }, []);

  const visible = sourceKind === 'youtube-embed' || sourceKind === 'video';
  const hasNotice = status === 'blocked' || (status === 'error' && Boolean(lastError));

  return (
    <div
      className={
        visible || hasNotice
          ? 'mx-auto w-full max-w-[min(100%,1240px,calc(68dvh*16/9))] pb-4 space-y-2'
          : 'hidden'
      }
    >
      <React.Suspense fallback={null}>
        <PlayerHostHeader />
      </React.Suspense>

      {status === 'blocked' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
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
