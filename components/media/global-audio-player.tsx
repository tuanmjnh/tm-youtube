'use client';

import * as React from 'react';
import {
  ChevronDown,
  Film,
  ListMusic,
  Maximize2,
  Minimize2,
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
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { Artwork } from '@/components/shared/artwork';
import { IconButton } from '@/components/shared/icon-button';
import { PlayerSeekBar } from '@/components/media/player-seek-bar';
import { toast } from 'sonner';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { capabilityFor } from '@/modules/player/domain/playbackSource';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv|ts)$/i;

const MINI_BAR_HEIGHTS = [10, 16, 12, 18];
const STAGE_BAR_CONFIG = [
  { height: 28, delay: 0 },
  { height: 48, delay: 110 },
  { height: 68, delay: 220 },
  { height: 40, delay: 75 },
  { height: 84, delay: 310 },
  { height: 56, delay: 165 },
  { height: 92, delay: 40 },
  { height: 64, delay: 255 },
  { height: 44, delay: 140 },
  { height: 76, delay: 290 },
  { height: 52, delay: 90 },
  { height: 34, delay: 200 },
];

function MiniAudioEqualizer({ active }: { active: boolean }) {
  return (
    <div
      className="flex h-8 w-8 shrink-0 items-end justify-center gap-0.5 rounded-[6px] border border-border/70 bg-primary/10 px-1.5 py-1.5"
      aria-hidden="true"
    >
      {MINI_BAR_HEIGHTS.map((h, idx) => (
        <span
          key={idx}
          className={cn('w-0.5 rounded-full bg-primary', active && 'animate-eq-wave')}
          style={{
            height: active ? `${h}px` : `${Math.round(h * 0.45)}px`,
            animationDelay: `${idx * 140}ms`,
          }}
        />
      ))}
    </div>
  );
}

function AudioVisualizerStage({
  active,
  expanded,
  label,
}: {
  active: boolean;
  expanded: boolean;
  label: string;
}) {
  return (
    <div
      className={cn(
        'relative flex items-center justify-center rounded-[16px] border border-border/70 bg-gradient-to-br from-primary/20 via-primary/8 to-card shadow-inner',
        expanded ? 'h-56 w-full max-w-md sm:h-64' : 'h-40 w-44 sm:h-48 sm:w-56'
      )}
      role="img"
      aria-label={label}
    >
      <div className={cn('flex items-end gap-1.5', expanded ? 'h-28 gap-2' : 'h-20')}>
        {STAGE_BAR_CONFIG.map((bar, idx) => (
          <span
            key={idx}
            className={cn(
              'rounded-full bg-primary/85 transition-opacity',
              expanded ? 'w-2.5' : 'w-1.5 sm:w-2',
              active ? 'animate-eq-wave opacity-100' : 'opacity-45'
            )}
            style={{
              height: active ? `${bar.height}%` : `${Math.max(22, Math.round(bar.height * 0.32))}%`,
              animationDelay: `${bar.delay}ms`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Capability-driven Unified Player Dock covering Audio tracks (animated spectrum UI, no cover image),
 * Official YouTube IFrame embeds, and Local/HLS Videos with a single interactive seekbar.
 */
export function GlobalAudioPlayer() {
  const isMobile = useIsMobile();
  const { t } = useT();

  const currentSource = usePlayerStore((s) => s.currentSource);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const storeCapabilities = usePlayerStore((s) => s.capabilities);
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
  const openVideoModal = useUiStore((s) => s.openVideoModal);

  const [isAudioFullscreen, setIsAudioFullscreen] = React.useState(false);
  const [prevFullPlayerOpen, setPrevFullPlayerOpen] = React.useState(fullPlayerOpen);
  if (fullPlayerOpen !== prevFullPlayerOpen) {
    setPrevFullPlayerOpen(fullPlayerOpen);
    if (!fullPlayerOpen) {
      setIsAudioFullscreen(false);
    }
  }

  // One-time-per-device hint; browsers with blocked storage simply skip it.
  React.useEffect(() => {
    if (!isMobile || currentSource?.kind !== 'audio') return;
    if (status !== 'playing' && status !== 'buffering') return;
    try {
      if (window.localStorage.getItem('tm.backgroundAudioHintShown')) return;
      window.localStorage.setItem('tm.backgroundAudioHintShown', '1');
      toast(t.settings.backgroundAudioHint);
    } catch {
      // Ignore unavailable storage.
    }
  }, [isMobile, status, currentSource, t]);

  if (!currentSource) return null;

  const effectiveKind = sourceKind ?? currentSource.kind;
  const capabilities = storeCapabilities ?? capabilityFor(effectiveKind);
  const isAudio = effectiveKind === 'audio';
  const activeAudioTrack = isAudio
    ? (currentTrack ?? (currentSource.kind === 'audio' ? currentSource.track : null))
    : null;

  const displayTitle =
    currentSource.kind === 'youtube-embed'
      ? currentSource.title
      : currentSource.kind === 'video'
        ? currentSource.target.title
        : (activeAudioTrack?.title ?? currentSource.track.title);

  const displaySubtitle =
    currentSource.kind === 'youtube-embed'
      ? (currentSource.channelTitle || t.player.youtubeEmbed)
      : currentSource.kind === 'video'
        ? t.player.localVideo
        : (activeAudioTrack?.artist || 'Local Audio');

  const artworkSrc =
    currentSource.kind === 'youtube-embed'
      ? currentSource.thumbnailUrl
      : undefined;

  const artworkKind =
    currentSource.kind === 'youtube-embed' ? 'youtube' : 'video';

  const effectiveDuration =
    durationSeconds > 0
      ? durationSeconds
      : isAudio
        ? (activeAudioTrack?.durationSeconds ?? 0)
        : 0;

  const isPlaying = status === 'playing' || status === 'buffering' || status === 'loading';
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;

  const canSwitchAudioToVideo = Boolean(
    activeAudioTrack?.opfsKey && VIDEO_EXT_RE.test(activeAudioTrack.opfsKey)
  );

  const handleSwitchToVideoModal = () => {
    if (!activeAudioTrack?.opfsKey) return;
    setIsAudioFullscreen(false);
    openVideoModal({
      title: activeAudioTrack.title,
      opfsKey: activeAudioTrack.opfsKey,
      isHls: false,
      mimeType: activeAudioTrack.mimeType?.startsWith('audio/')
        ? activeAudioTrack.mimeType.replace(/^audio\//, 'video/')
        : activeAudioTrack.mimeType,
      trackId: activeAudioTrack.id,
      artist: activeAudioTrack.artist,
      durationSeconds: activeAudioTrack.durationSeconds,
    });
  };

  return (
    <>
      <div
        role="region"
        aria-label={t.a11y.playerControls}
        className="glass-surface shrink-0 border-x-0 border-b-0 px-2.5 pt-1.5 pb-2 sm:px-4 md:px-6 2xl:px-8"
      >
        <div className="mx-auto max-w-[1440px] 2xl:max-w-[1840px] space-y-1">
          {/* Single interactive full-width seekbar (suppressed inline when full modal is open) */}
          {!fullPlayerOpen && (
            <PlayerSeekBar
              positionSeconds={positionSeconds}
              durationSeconds={effectiveDuration}
              disabled={!capabilities.seek}
              ariaLabel={t.player.seekPosition}
              onCommit={(val) => playerCoordinator.seek(val)}
            />
          )}

          <div className="flex items-center justify-between gap-2 sm:gap-3">
            {/* Left: Visualizer (for audio) or Artwork (for video/YouTube) + Title/Subtitle */}
            {isAudio ? (
              <button
                type="button"
                onClick={() => setFullPlayerOpen(true)}
                className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5 text-left rounded-[6px] p-0.5 hover:bg-accent/50 transition-colors cursor-pointer md:max-w-sm lg:max-w-md"
              >
                <MiniAudioEqualizer active={isPlaying} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs sm:text-[13px] font-medium text-foreground">
                    {displayTitle}
                  </p>
                  <p className="truncate text-[10px] sm:text-[11px] text-muted-foreground">
                    {displaySubtitle}
                  </p>
                </div>
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5 md:max-w-sm lg:max-w-md">
                <Artwork
                  src={artworkSrc}
                  alt={displayTitle}
                  kind={artworkKind}
                  size="xs"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs sm:text-[13px] font-medium text-foreground">
                    {displayTitle}
                  </p>
                  <p className="truncate text-[10px] sm:text-[11px] text-muted-foreground">
                    {displaySubtitle}
                  </p>
                </div>
              </div>
            )}

            {/* Center: Transport */}
            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              {capabilities.shuffle && (
                <div className="hidden md:flex items-center gap-1">
                  <IconButton
                    icon={Shuffle}
                    label="Toggle shuffle"
                    tooltip={shuffle ? 'Shuffle on' : 'Shuffle off'}
                    size="icon-sm"
                    variant={shuffle ? 'secondary' : 'ghost'}
                    onClick={() => playerCoordinator.toggleShuffle()}
                  />
                </div>
              )}

              {capabilities.queue && (
                <IconButton
                  icon={SkipBack}
                  label="Previous track"
                  tooltip="Previous"
                  size="icon-sm"
                  onClick={() => playerCoordinator.skipPrevious()}
                />
              )}

              <Button
                size="icon"
                variant="default"
                aria-label={isPlaying ? t.player.pause : t.player.play}
                onClick={() => void playerCoordinator.togglePlayback()}
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 ml-0.5" aria-hidden="true" />
                )}
              </Button>

              {capabilities.queue && (
                <IconButton
                  icon={SkipForward}
                  label="Next track"
                  tooltip="Next"
                  size="icon-sm"
                  onClick={() => playerCoordinator.skipNext()}
                />
              )}

              {capabilities.repeat && (
                <div className="hidden md:flex items-center gap-1">
                  <IconButton
                    icon={RepeatIcon}
                    label={`Repeat mode: ${repeat}`}
                    tooltip={`Repeat: ${repeat}`}
                    size="icon-sm"
                    variant={repeat !== 'off' ? 'secondary' : 'ghost'}
                    onClick={() => playerCoordinator.cycleRepeat()}
                  />
                </div>
              )}
            </div>

            {/* Right: Volume + Queue / Dismiss */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {(capabilities.volume || capabilities.mute) && (
                <div className="hidden md:flex items-center gap-1.5 w-28 shrink-0">
                  {capabilities.mute && (
                    <IconButton
                      icon={muted || volume === 0 ? VolumeX : Volume2}
                      label={muted ? 'Unmute' : 'Mute'}
                      tooltip={muted ? 'Unmute' : 'Mute'}
                      size="icon-sm"
                      onClick={() => playerCoordinator.setMuted(!muted)}
                    />
                  )}
                  {capabilities.volume && (
                    <Slider
                      aria-label={t.a11y.volume}
                      value={[muted ? 0 : Math.round(volume * 100)]}
                      max={100}
                      step={1}
                      onValueChange={([val]) => playerCoordinator.setVolume(val / 100)}
                    />
                  )}
                </div>
              )}

              {isAudio && (
                <IconButton
                  icon={Maximize2}
                  label={t.player.fullscreen}
                  tooltip={t.player.fullscreen}
                  size="icon-sm"
                  onClick={() => {
                    setIsAudioFullscreen(true);
                    setFullPlayerOpen(true);
                  }}
                />
              )}

              {capabilities.queue ? (
                <IconButton
                  icon={ListMusic}
                  label={t.player.playbackQueue}
                  tooltip={`${t.player.queue} (${queueIds.length})`}
                  size="icon-sm"
                  onClick={() => setQueueSheetOpen(true)}
                />
              ) : (
                <IconButton
                  icon={X}
                  label={t.player.close}
                  tooltip={t.player.close}
                  size="icon-sm"
                  onClick={() => playerCoordinator.stopPlayback()}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Shared Audio Modal Player (Animated Visualizer Only, Fullscreen-capable) */}
      {isAudio && activeAudioTrack && (
        <Dialog open={fullPlayerOpen} onOpenChange={setFullPlayerOpen}>
          <DialogContent
            side={isMobile && !isAudioFullscreen ? 'bottom' : 'center'}
            showClose={false}
            onEscapeKeyDown={(e) => {
              if (isAudioFullscreen) {
                e.preventDefault();
                setIsAudioFullscreen(false);
              }
            }}
            className={cn(
              isAudioFullscreen
                ? 'left-0 top-0 translate-x-0 translate-y-0 w-screen h-[100dvh] max-w-none max-h-[100dvh] rounded-none border-0 p-4 sm:p-6'
                : 'md:max-w-md'
            )}
          >
            <DialogHeader className="pr-0">
              <div className="flex items-center justify-between gap-2">
                <DialogTitle className="text-sm font-medium text-muted-foreground">
                  {t.player.nowPlaying}
                </DialogTitle>
                <div className="flex items-center gap-1 shrink-0">
                  {canSwitchAudioToVideo && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={handleSwitchToVideoModal}
                    >
                      <Film className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">{t.player.switchToVideo}</span>
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setIsAudioFullscreen((v) => !v)}
                    aria-label={isAudioFullscreen ? t.player.exitFullscreen : t.player.fullscreen}
                  >
                    {isAudioFullscreen ? (
                      <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">
                      {isAudioFullscreen ? t.player.exitFullscreen : t.player.fullscreen}
                    </span>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setFullPlayerOpen(false)}
                  >
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.player.minimize}</span>
                  </Button>
                </div>
              </div>
              <DialogDescription className="sr-only">
                {t.player.musicVisualizer}: {activeAudioTrack.title}
              </DialogDescription>
            </DialogHeader>

            <div
              className={cn(
                'flex min-h-0 flex-col',
                isAudioFullscreen
                  ? 'mt-0 w-full flex-1 justify-center overflow-y-auto pr-0'
                  : 'mt-3 flex-1 overflow-y-auto pr-1'
              )}
            >
              <div className="flex flex-col items-center text-center">
                <AudioVisualizerStage
                  active={isPlaying}
                  expanded={isAudioFullscreen}
                  label={`${t.player.musicVisualizer}: ${activeAudioTrack.title}`}
                />
                <h2
                  className={cn(
                    'mt-4 max-w-full truncate font-semibold text-foreground',
                    isAudioFullscreen ? 'text-xl sm:text-2xl' : 'text-base'
                  )}
                >
                  {activeAudioTrack.title}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {activeAudioTrack.artist || 'Local Audio'} · {activeAudioTrack.sourceType}
                </p>
              </div>

              <div className="mt-5">
                <PlayerSeekBar
                  positionSeconds={positionSeconds}
                  durationSeconds={effectiveDuration}
                  disabled={!capabilities.seek}
                  ariaLabel={t.player.seekPosition}
                  onCommit={(val) => playerCoordinator.seek(val)}
                />
              </div>

              <div className="mt-4 flex items-center justify-center gap-2 sm:gap-3">
                <IconButton
                  icon={Shuffle}
                  label="Toggle shuffle"
                  variant={shuffle ? 'secondary' : 'ghost'}
                  onClick={() => playerCoordinator.toggleShuffle()}
                />
                <IconButton
                  icon={SkipBack}
                  label="Previous track"
                  variant="outline"
                  onClick={() => playerCoordinator.skipPrevious()}
                />
                <Button
                  size="lg"
                  aria-label={isPlaying ? t.player.pause : t.player.play}
                  onClick={() => void playerCoordinator.togglePlayback()}
                  className="h-10 px-5 sm:px-6"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{isPlaying ? t.player.pause : t.player.play}</span>
                </Button>
                <IconButton
                  icon={SkipForward}
                  label="Next track"
                  variant="outline"
                  onClick={() => playerCoordinator.skipNext()}
                />
                <IconButton
                  icon={RepeatIcon}
                  label={`Repeat mode: ${repeat}`}
                  variant={repeat !== 'off' ? 'secondary' : 'ghost'}
                  onClick={() => playerCoordinator.cycleRepeat()}
                />
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                {capabilities.sleepTimer && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="xs" variant={sleepTimerEndsAt ? 'secondary' : 'outline'}>
                        <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{sleepTimerEndsAt ? t.player.sleepTimerActive : t.player.sleepTimer}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-48 p-2 z-[80]">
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
                )}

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
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Queue Sheet / Bottom Drawer (Audio only — animation bars, no cover artwork) */}
      {isAudio && (
        <Dialog open={queueSheetOpen} onOpenChange={setQueueSheetOpen}>
          <DialogContent side={isMobile ? 'bottom' : 'right'}>
            <DialogHeader>
              <DialogTitle>{t.player.playbackQueue}</DialogTitle>
              <DialogDescription className="space-y-1">
                <span>
                  {queueIds.length} {queueIds.length === 1 ? 'track' : 'tracks'} in playlist order
                </span>
                {shuffle && (
                  <span className="block text-warning">
                    Shuffle is on: Next follows the shuffled order, so it may not match the list
                    below.
                  </span>
                )}
              </DialogDescription>
            </DialogHeader>

            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {shuffle ? 'Shuffled playback order' : 'Sequential'} · Repeat: {repeat}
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
                      <MiniAudioEqualizer active={isCurrent && isPlaying} />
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
      )}
    </>
  );
}
