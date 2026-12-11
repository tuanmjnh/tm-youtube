'use client';

import * as React from 'react';
import { Film, Headphones, Maximize2, Minimize2, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { StatusBadge } from '@/components/shared/status-badge';
import {
  attachStandaloneVideoSource,
  probeVideoDecodingSupport,
  type AttachedVideoSession,
  type VideoCapabilitiesReport,
  type VideoQualityLevel,
} from '@/modules/video/playback/hlsVideoAdapter';
import { readOpfsFile } from '@/storage/opfs/opfsStorage';
import type { TrackRecord } from '@/storage/db/mediaDb';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';
import { cn } from '@/lib/utils';

export interface StandaloneVideoTarget {
  title: string;
  src?: string;
  opfsKey?: string;
  isHls?: boolean;
  mimeType?: string;
  trackId?: string;
  artist?: string;
  durationSeconds?: number;
}

type WebkitVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

function StandaloneVideoContent({
  target,
  containerRef,
  isFullscreen,
  onToggleFullscreen,
  onSwitchToAudio,
}: {
  target: StandaloneVideoTarget;
  containerRef: React.RefObject<HTMLDivElement | null>;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onSwitchToAudio?: () => void;
}) {
  const { t } = useT();
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const sessionRef = React.useRef<AttachedVideoSession | null>(null);
  const [levels, setLevels] = React.useState<VideoQualityLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = React.useState<number>(-1);
  const [capReport, setCapReport] = React.useState<VideoCapabilitiesReport | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    probeVideoDecodingSupport({ contentType: target.mimeType })
      .then((report) => {
        if (active) setCapReport(report);
      })
      .catch(() => undefined);

    async function mountVideo() {
      if (!videoRef.current) return;
      let resolvedSrc = target.src;

      if (!resolvedSrc && target.opfsKey) {
        const file = await readOpfsFile(target.opfsKey);
        if (!file) {
          if (active) setErrorMsg('Local OPFS video file not found.');
          return;
        }
        objectUrl = URL.createObjectURL(file);
        resolvedSrc = objectUrl;
      }

      if (!resolvedSrc || !active || !videoRef.current) return;

      try {
        const session = await attachStandaloneVideoSource(videoRef.current, {
          src: resolvedSrc,
          isHls: Boolean(target.isHls),
          onLevels: (lvls) => {
            if (active) setLevels(lvls);
          },
          onError: (msg) => {
            if (active) setErrorMsg(msg);
          },
        });
        if (!active) {
          session.destroy();
          return;
        }
        sessionRef.current = session;
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load video stream');
        }
      }
    }

    void mountVideo();

    return () => {
      active = false;
      sessionRef.current?.destroy();
      sessionRef.current = null;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [target]);

  const handleFullscreenClick = () => {
    if (isFullscreen) {
      onToggleFullscreen();
      return;
    }
    const hostEl = containerRef.current;
    const vidEl = videoRef.current as WebkitVideoElement | null;
    if (hostEl && typeof hostEl.requestFullscreen === 'function') {
      void hostEl.requestFullscreen().catch(() => {
        if (vidEl?.webkitEnterFullscreen) {
          vidEl.webkitEnterFullscreen();
        } else {
          onToggleFullscreen();
        }
      });
      return;
    }
    if (vidEl?.webkitEnterFullscreen) {
      vidEl.webkitEnterFullscreen();
      return;
    }
    onToggleFullscreen();
  };

  return (
    <div className={cn('mt-3 flex flex-col gap-3', isFullscreen && 'flex-1 min-h-0')}>
      <div
        className={cn(
          'w-full overflow-hidden rounded-[10px] border border-border bg-black flex items-center justify-center',
          isFullscreen ? 'flex-1 min-h-0 rounded-[8px]' : 'aspect-video'
        )}
      >
        <video
          ref={videoRef}
          controls
          playsInline
          className="h-full w-full object-contain"
        />
      </div>

      {errorMsg && (
        <div className="rounded-[6px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          {capReport && (
            <StatusBadge
              label={
                capReport.smooth
                  ? t.video.decodingSmooth
                  : capReport.supported
                    ? t.video.decodingSupported
                    : t.video.decodingFallback
              }
              tone={capReport.smooth ? 'success' : 'neutral'}
              icon={<ShieldCheck className="h-3 w-3" aria-hidden="true" />}
            />
          )}

          {levels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="xs"
                variant={selectedLevel === -1 ? 'default' : 'outline'}
                onClick={() => {
                  setSelectedLevel(-1);
                  sessionRef.current?.setLevel(-1);
                }}
              >
                {t.video.qualityAuto}
              </Button>
              {levels.map((lvl) => (
                <Button
                  key={lvl.index}
                  size="xs"
                  variant={selectedLevel === lvl.index ? 'default' : 'outline'}
                  onClick={() => {
                    setSelectedLevel(lvl.index);
                    sessionRef.current?.setLevel(lvl.index);
                  }}
                >
                  {lvl.height ? `${lvl.height}p` : lvl.label}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onSwitchToAudio && (
            <Button size="xs" variant="outline" onClick={onSwitchToAudio}>
              <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.video.listenAudioMode}</span>
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={handleFullscreenClick}>
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isFullscreen ? t.video.exitFullscreen : t.video.fullscreen}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

export function StandaloneVideoModal({
  target,
  onClose,
}: {
  target: StandaloneVideoTarget | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const setFullPlayerOpen = useUiStore((s) => s.setFullPlayerOpen);
  const dialogContainerRef = React.useRef<HTMLDivElement>(null);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = React.useState(false);
  const hasTarget = Boolean(target);
  const [prevHasTarget, setPrevHasTarget] = React.useState(hasTarget);
  if (hasTarget !== prevHasTarget) {
    setPrevHasTarget(hasTarget);
    if (!hasTarget) {
      setIsExpanded(false);
    }
  }

  const isFullscreen = isExpanded || isNativeFullscreen;

  React.useEffect(() => {
    if (target) {
      playerCoordinator.stopPlayback();
    }
  }, [target]);

  React.useEffect(() => {
    const handleFsChange = () => {
      const fsEl = document.fullscreenElement;
      const activeHere = Boolean(fsEl && dialogContainerRef.current && fsEl === dialogContainerRef.current);
      setIsNativeFullscreen(activeHere);
      if (!fsEl) {
        setIsExpanded(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  React.useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'f' && e.key !== 'F') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
        return;
      }
      e.preventDefault();
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
        setIsExpanded(false);
      } else if (dialogContainerRef.current?.requestFullscreen) {
        void dialogContainerRef.current.requestFullscreen().catch(() => setIsExpanded((v) => !v));
      } else {
        setIsExpanded((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target]);

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      setIsExpanded(false);
      return;
    }
    setIsExpanded((v) => !v);
  };

  const handleClose = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setIsExpanded(false);
    onClose();
  };

  const canSwitchToAudio =
    Boolean(target) && !target?.isHls && Boolean(target?.opfsKey || target?.src);

  const handleSwitchToAudio = target && canSwitchToAudio
    ? () => {
        const audioTrack: TrackRecord = {
          id: target.trackId || `trk_vid_audio_${target.opfsKey || target.title}`,
          title: target.title || t.player.localVideo,
          artist: target.artist || t.player.localVideo,
          durationSeconds: target.durationSeconds,
          mimeType: (target.mimeType || 'audio/mp4').replace(/^video\//, 'audio/'),
          sourceType: target.opfsKey ? 'opfs-file' : 'direct-audio',
          sourceProviderId: target.opfsKey ? 'opfs-local' : 'direct-http',
          opfsKey: target.opfsKey,
          url: target.opfsKey ? undefined : target.src,
          rights: 'user-owned',
          createdAt: Date.now(),
        };
        handleClose();
        void playerCoordinator.selectTrack(audioTrack, [audioTrack], {
          autoplay: true,
          origin: 'user-action',
        });
        setFullPlayerOpen(true);
      }
    : undefined;

  const contentKey = target
    ? `${target.opfsKey ?? ''}:${target.src ?? ''}:${String(Boolean(target.isHls))}`
    : 'empty';

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        ref={dialogContainerRef}
        showClose={false}
        onEscapeKeyDown={(e) => {
          if (isExpanded && !document.fullscreenElement) {
            e.preventDefault();
            setIsExpanded(false);
          }
        }}
        className={cn(
          isFullscreen
            ? 'left-0 top-0 translate-x-0 translate-y-0 w-screen h-[100dvh] max-w-none max-h-[100dvh] rounded-none border-0 p-4 sm:p-6'
            : 'max-w-3xl'
        )}
      >
        <DialogHeader className="pr-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <DialogTitle className="flex items-center gap-2 truncate">
                <Film className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                <span className="truncate">{target?.title || t.video.playerTitle}</span>
              </DialogTitle>
              <DialogDescription>{t.video.isolatedNotice}</DialogDescription>
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={handleClose}
              aria-label={t.player.close}
              className="shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </DialogHeader>

        {target && (
          <StandaloneVideoContent
            key={contentKey}
            target={target}
            containerRef={dialogContainerRef}
            isFullscreen={isFullscreen}
            onToggleFullscreen={handleToggleFullscreen}
            onSwitchToAudio={handleSwitchToAudio}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
