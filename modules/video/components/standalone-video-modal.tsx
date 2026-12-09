'use client';

import * as React from 'react';
import { Film, ShieldCheck } from 'lucide-react';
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
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { useT } from '@/stores/preferences-store';

export interface StandaloneVideoTarget {
  title: string;
  src?: string;
  opfsKey?: string;
  isHls?: boolean;
  mimeType?: string;
}

function StandaloneVideoContent({ target }: { target: StandaloneVideoTarget }) {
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

  return (
    <div className="mt-3 space-y-3">
      <div className="aspect-video w-full overflow-hidden rounded-[10px] border border-border bg-black">
        <video
          ref={videoRef}
          controls
          playsInline
          className="h-full w-full"
        />
      </div>

      {errorMsg && (
        <div className="rounded-[6px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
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
        </div>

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
  React.useEffect(() => {
    if (target) {
      playerCoordinator.stopPlayback();
    }
  }, [target]);
  const contentKey = target
    ? `${target.opfsKey ?? ''}:${target.src ?? ''}:${String(Boolean(target.isHls))}`
    : 'empty';

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 truncate">
            <Film className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <span className="truncate">{target?.title || t.video.playerTitle}</span>
          </DialogTitle>
          <DialogDescription>{t.video.isolatedNotice}</DialogDescription>
        </DialogHeader>

        {target && <StandaloneVideoContent key={contentKey} target={target} />}
      </DialogContent>
    </Dialog>
  );
}
