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

/**
 * Capability-driven Unified Player Dock covering Audio tracks, Official YouTube IFrame embeds,
 * and Local/HLS Videos with a single full-width interactive seekbar.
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

  const fullPlayerOpen = useUiStore((s) => s.fullPlayerOpen);
  const setFullPlayerOpen = useUiStore((s) => s.setFullPlayerOpen);
  const queueSheetOpen = useUiStore((s) => s.queueSheetOpen);
  const setQueueSheetOpen = useUiStore((s) => s.setQueueSheetOpen);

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
      : currentSource.kind === 'audio'
        ? (activeAudioTrack?.artworkUrl ?? currentSource.track.artworkUrl)
        : undefined;

  const artworkKind =
    currentSource.kind === 'youtube-embed'
      ? 'youtube'
      : currentSource.kind === 'video'
        ? 'video'
        : activeAudioTrack?.sourceType === 'podcast'
          ? 'podcast'
          : 'audio';

  const effectiveDuration =
    durationSeconds > 0
      ? durationSeconds
      : isAudio
        ? (activeAudioTrack?.durationSeconds ?? 0)
        : 0;

  const isPlaying = status === 'playing' || status === 'buffering' || status === 'loading';
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;

  return (
    <>
      <div
        role="region"
        aria-label="Unified media player controls"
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
            {/* Left: Artwork + Title/Subtitle */}
            {isAudio ? (
              <button
                type="button"
                onClick={() => setFullPlayerOpen(true)}
                className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5 text-left rounded-[6px] p-0.5 hover:bg-accent/50 transition-colors cursor-pointer md:max-w-sm lg:max-w-md"
              >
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
                    onClick={() => audioPlaybackService.toggleShuffle()}
                  />
                </div>
              )}

              {capabilities.queue && (
                <IconButton
                  icon={SkipBack}
                  label="Previous track"
                  tooltip="Previous"
                  size="icon-sm"
                  onClick={() => void audioPlaybackService.previousTrack()}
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
                  onClick={() => void audioPlaybackService.nextTrack()}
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
                    onClick={() => audioPlaybackService.cycleRepeat()}
                  />
                </div>
              )}
            </div>

            {/* Right: Volume + Queue / Dismiss */}
            <div className="flex items-center gap-2 shrink-0">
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
                      aria-label="Volume"
                      value={[muted ? 0 : Math.round(volume * 100)]}
                      max={100}
                      step={1}
                      onValueChange={([val]) => playerCoordinator.setVolume(val / 100)}
                    />
                  )}
                </div>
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

      {/* Full-Screen / Mobile Now Playing Modal (Audio only) */}
      {isAudio && activeAudioTrack && (
        <Dialog open={fullPlayerOpen} onOpenChange={setFullPlayerOpen}>
          <DialogContent side={isMobile ? 'bottom' : 'center'} className="md:max-w-md">
            <DialogHeader>
              <div className="flex items-center justify-between">
                <DialogTitle className="text-sm font-medium text-muted-foreground">
                  {t.player.nowPlaying}
                </DialogTitle>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setFullPlayerOpen(false)}
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.player.minimize}
                </Button>
              </div>
              <DialogDescription className="sr-only">
                Full playback controls for {activeAudioTrack.title}
              </DialogDescription>
            </DialogHeader>

            <div className="mt-3 flex-1 min-h-0 overflow-y-auto pr-1">
              <div className="flex flex-col items-center text-center">
                {/* Audio has no video frame; the animated bars show playback state instead. */}
                <div
                  className="flex h-40 w-40 items-center justify-center rounded-[14px] bg-gradient-to-br from-primary/25 via-primary/10 to-transparent shadow-md sm:h-52 sm:w-52"
                  role="img"
                  aria-label={activeAudioTrack.title}
                >
                  <div className="flex h-16 items-end gap-1.5 sm:h-20">
                    {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                      <span
                        key={i}
                        className={`w-2 rounded-full bg-primary/80 ${isPlaying ? 'animate-bounce' : ''}`}
                        style={{
                          height: isPlaying ? `${28 + (i % 4) * 12}px` : `${12 + (i % 3) * 6}px`,
                          animationDelay: `${i * 90}ms`,
                          animationDuration: '900ms',
                        }}
                      />
                    ))}
                  </div>
                </div>
                <h2 className="mt-4 max-w-full truncate text-base font-semibold text-foreground">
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

      {/* Queue Sheet / Bottom Drawer (Audio only) */}
      {isAudio && (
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
      )}
    </>
  );
}
