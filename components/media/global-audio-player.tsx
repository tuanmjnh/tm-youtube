'use client';

import * as React from 'react';
import {
  ChevronDown,
  ListMusic,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { Artwork } from '@/components/shared/artwork';
import { IconButton } from '@/components/shared/icon-button';
import { formatDuration } from '@/lib/formatters';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';
import { useIsMobile } from '@/hooks/use-mobile';

export function GlobalAudioPlayer() {
  const isMobile = useIsMobile();
  const { t } = useT();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);
  const positionSeconds = usePlayerStore((s) => s.positionSeconds);
  const durationSeconds = usePlayerStore((s) => s.durationSeconds);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const repeat = usePlayerStore((s) => s.repeat);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const tracksById = usePlayerStore((s) => s.tracksById);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);

  const fullPlayerOpen = useUiStore((s) => s.fullPlayerOpen);
  const setFullPlayerOpen = useUiStore((s) => s.setFullPlayerOpen);
  const queueSheetOpen = useUiStore((s) => s.queueSheetOpen);
  const setQueueSheetOpen = useUiStore((s) => s.setQueueSheetOpen);

  const sourceKind = usePlayerStore((s) => s.sourceKind);

  if (!currentTrack) return null;
  if (sourceKind === 'youtube-embed' || sourceKind === 'video') return null;

  const isPlaying = status === 'playing' || status === 'buffering' || status === 'loading';
  const effectiveDuration = durationSeconds || currentTrack.durationSeconds || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min((positionSeconds / effectiveDuration) * 100, 100) : 0;

  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;

  return (
    <>
      {/* Persistent dock / mini-player inside flex column so scroll region stays balanced with min-h-0 */}
      <div
        role="region"
        aria-label="Music player controls"
        className="glass-surface shrink-0 border-x-0 border-b-0 px-3 py-2 md:px-5"
      >
        {/* Top micro progress hairline */}
        <div className="mb-1.5 h-0.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full bg-primary transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="mx-auto flex max-w-[1440px] 2xl:max-w-[1800px] items-center justify-between gap-3">
          {/* Left: Artwork + Title */}
          <button
            type="button"
            onClick={() => setFullPlayerOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left rounded-[6px] p-0.5 hover:bg-accent/50 transition-colors cursor-pointer md:max-w-xs"
          >
            <Artwork
              src={currentTrack.artworkUrl}
              alt={currentTrack.title}
              kind={currentTrack.sourceType === 'podcast' ? 'podcast' : 'audio'}
              size="xs"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-foreground">
                {currentTrack.title}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {currentTrack.artist || 'Local Audio'}
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums font-mono">
                  {formatDuration(positionSeconds)}
                  {effectiveDuration > 0 ? ` / ${formatDuration(effectiveDuration)}` : ''}
                </span>
              </p>
            </div>
          </button>

          {/* Center: Transport */}
          <div className="flex items-center gap-1">
            <div className="hidden md:flex items-center gap-1">
              <IconButton
                icon={Shuffle}
                label="Toggle shuffle"
                tooltip={shuffle ? 'Shuffle on' : 'Shuffle off'}
                size="icon-sm"
                variant={shuffle ? 'secondary' : 'ghost'}
                onClick={() => audioPlaybackService.toggleShuffle()}
              />
            </div>

            <IconButton
              icon={SkipBack}
              label="Previous track"
              tooltip="Previous"
              size="icon-sm"
              onClick={() => void audioPlaybackService.previousTrack()}
            />

            <Button
              size="icon"
              variant="default"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={() => void audioPlaybackService.togglePlayPause()}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 ml-0.5" aria-hidden="true" />
              )}
            </Button>

            <IconButton
              icon={SkipForward}
              label="Next track"
              tooltip="Next"
              size="icon-sm"
              onClick={() => void audioPlaybackService.nextTrack()}
            />

            <div className="hidden md:flex items-center gap-1">
              <IconButton
                icon={RepeatIcon}
                label={`Repeat mode: ${repeat}`}
                tooltip={`Repeat: ${repeat}`}
                size="icon-sm"
                variant={repeat !== 'off' ? 'secondary' : 'ghost'}
                onClick={() => audioPlaybackService.cycleRepeat()}
              />
            </div>
          </div>

          {/* Right: Desktop seek + volume + queue */}
          <div className="hidden lg:flex items-center gap-3 w-72 shrink-0">
            <Slider
              aria-label="Seek audio position"
              value={[positionSeconds]}
              max={effectiveDuration > 0 ? effectiveDuration : 100}
              step={1}
              onValueChange={([val]) => audioPlaybackService.seek(val)}
              className="flex-1"
            />
            <div className="flex items-center gap-1.5 w-24 shrink-0">
              <IconButton
                icon={muted || volume === 0 ? VolumeX : Volume2}
                label={muted ? 'Unmute' : 'Mute'}
                tooltip={muted ? 'Unmute' : 'Mute'}
                size="icon-sm"
                onClick={() => audioPlaybackService.toggleMute()}
              />
              <Slider
                aria-label="Volume"
                value={[muted ? 0 : Math.round(volume * 100)]}
                max={100}
                step={1}
                onValueChange={([val]) => audioPlaybackService.setVolume(val / 100)}
              />
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <IconButton
              icon={ListMusic}
              label={t.player.playbackQueue}
              tooltip={`${t.player.queue} (${queueIds.length})`}
              size="icon-sm"
              onClick={() => setQueueSheetOpen(true)}
            />
          </div>
        </div>
      </div>

      {/* Full-Screen / Mobile Now Playing Modal */}
      <Dialog open={fullPlayerOpen} onOpenChange={setFullPlayerOpen}>
        <DialogContent side={isMobile ? 'bottom' : 'center'} className="max-w-md">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle className="text-sm font-medium text-muted-foreground">
                {t.player.nowPlaying}
              </DialogTitle>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setFullPlayerOpen(false)}
                className="mr-6"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                {t.player.minimize}
              </Button>
            </div>
            <DialogDescription className="sr-only">
              Full playback controls for {currentTrack.title}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-3 flex flex-col items-center text-center">
            <Artwork
              src={currentTrack.artworkUrl}
              alt={currentTrack.title}
              kind={currentTrack.sourceType === 'podcast' ? 'podcast' : 'audio'}
              className="h-44 w-44 sm:h-52 sm:w-52 rounded-[14px] shadow-md"
            />
            <h2 className="mt-4 max-w-full truncate text-base font-semibold text-foreground">
              {currentTrack.title}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {currentTrack.artist || 'Local Audio'} · {currentTrack.sourceType}
            </p>
          </div>

          <div className="mt-5 space-y-1.5">
            <Slider
              aria-label="Track progress"
              value={[positionSeconds]}
              max={effectiveDuration > 0 ? effectiveDuration : 100}
              step={1}
              onValueChange={([val]) => audioPlaybackService.seek(val)}
            />
            <div className="flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
              <span>{formatDuration(positionSeconds)}</span>
              <span>{effectiveDuration > 0 ? formatDuration(effectiveDuration) : '--:--'}</span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-center gap-3">
            <IconButton
              icon={Shuffle}
              label="Toggle shuffle"
              variant={shuffle ? 'secondary' : 'ghost'}
              onClick={() => audioPlaybackService.toggleShuffle()}
            />
            <IconButton
              icon={SkipBack}
              label="Previous track"
              variant="outline"
              onClick={() => void audioPlaybackService.previousTrack()}
            />
            <Button
              size="lg"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={() => void audioPlaybackService.togglePlayPause()}
              className="h-10 px-6"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </Button>
            <IconButton
              icon={SkipForward}
              label="Next track"
              variant="outline"
              onClick={() => void audioPlaybackService.nextTrack()}
            />
            <IconButton
              icon={RepeatIcon}
              label={`Repeat mode: ${repeat}`}
              variant={repeat !== 'off' ? 'secondary' : 'ghost'}
              onClick={() => audioPlaybackService.cycleRepeat()}
            />
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="xs" variant={sleepTimerEndsAt ? 'secondary' : 'outline'}>
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sleepTimerEndsAt ? t.player.sleepTimerActive : t.player.sleepTimer}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-48 p-2">
                <p className="mb-1.5 px-1 text-[11px] font-medium text-muted-foreground">
                  Stop playback after
                </p>
                <div className="grid grid-cols-2 gap-1">
                  {[15, 30, 45, 60].map((mins) => (
                    <Button
                      key={mins}
                      size="xs"
                      variant="outline"
                      onClick={() => audioPlaybackService.setSleepTimer(mins)}
                    >
                      {mins} min
                    </Button>
                  ))}
                  {sleepTimerEndsAt && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="col-span-2"
                      onClick={() => audioPlaybackService.setSleepTimer(null)}
                    >
                      Turn off timer
                    </Button>
                  )}
                </div>
              </PopoverContent>
            </Popover>

            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setFullPlayerOpen(false);
                setQueueSheetOpen(true);
              }}
            >
              <ListMusic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.player.queue} ({queueIds.length})</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Queue Sheet / Bottom Drawer */}
      <Dialog open={queueSheetOpen} onOpenChange={setQueueSheetOpen}>
        <DialogContent side={isMobile ? 'bottom' : 'right'}>
          <DialogHeader>
            <DialogTitle>{t.player.playbackQueue}</DialogTitle>
            <DialogDescription>
              {queueIds.length} {queueIds.length === 1 ? 'track' : 'tracks'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {shuffle ? 'Shuffle' : 'Sequential'} · Repeat: {repeat}
            </span>
            {queueIds.length > 1 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => audioPlaybackService.clearQueue()}
              >
                {t.player.clearUpcoming}
              </Button>
            )}
          </div>

          <div className="mt-3 flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
            {queueIds.map((id, idx) => {
              const track = tracksById[id];
              if (!track) return null;
              const isCurrent = idx === queueIndex;
              return (
                <div
                  key={`${id}_${idx}`}
                  className={`flex items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2 ${
                    isCurrent ? 'border-primary/40 bg-primary/8' : 'border-transparent hover:bg-accent/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void playerCoordinator.selectTrack(track)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                  >
                    <Artwork src={track.artworkUrl} alt={track.title} size="xs" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        {track.title}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {track.artist || 'Local Audio'}
                      </p>
                    </div>
                  </button>
                  <IconButton
                    icon={Trash2}
                    label={`Remove ${track.title} from queue`}
                    size="icon-sm"
                    onClick={() => audioPlaybackService.removeFromQueue(id)}
                  />
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
