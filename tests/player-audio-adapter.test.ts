import { beforeEach, describe, expect, it, vi } from 'vitest';

const playTrack = vi.fn(async () => undefined);
const resumeCurrentTrack = vi.fn(async () => undefined);
const stopIfCurrentTrack = vi.fn();
const seek = vi.fn();
const pause = vi.fn();
const play = vi.fn(async () => undefined);
const setVolume = vi.fn();
const setMuted = vi.fn();
const getCurrentTrackId = vi.fn((): string | undefined => undefined);

vi.mock('@/modules/music/playback/audioPlaybackService', () => ({
  audioPlaybackService: {
    playTrack,
    resumeCurrentTrack,
    stopIfCurrentTrack,
    seek,
    pause,
    play,
    setVolume,
    setMuted,
    getCurrentTrackId,
  },
}));

describe('direct audio adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('plays through the existing audio service', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    const track = { id: 't1', title: 'T' };

    await adapter.attach({} as HTMLElement, { kind: 'audio', id: 'a1', track: track as never }, () =>
      undefined
    );
    await adapter.play();

    expect(playTrack).toHaveBeenCalledWith(track, undefined);
  });

  it('forwards the caller queue so an album keeps playing in order', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    const track = { id: 't1', title: 'T' };
    const queue = [track, { id: 't2', title: 'U' }];

    await adapter.attach(
      {} as HTMLElement,
      { kind: 'audio', id: 't1', track: track as never, queue: queue as never },
      () => undefined
    );
    await adapter.play();

    expect(playTrack).toHaveBeenCalledWith(track, queue);
  });

  it('refuses a non-audio source instead of throwing later', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    await expect(
      adapter.attach(
        {} as HTMLElement,
        { kind: 'youtube-embed', id: 'y', videoId: 'y', title: 'y' },
        () => undefined
      )
    ).rejects.toThrow(/only handles audio/i);
  });

  it('forwards seek, volume and mute to the service', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();

    adapter.seek?.(42);
    adapter.setVolume?.(0.3);
    adapter.setMuted?.(true);

    expect(seek).toHaveBeenCalledWith(42);
    expect(setVolume).toHaveBeenCalledWith(0.3);
    expect(setMuted).toHaveBeenCalledWith(true);
  });

  it('pauses explicitly instead of toggling', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    await adapter.attach(
      {} as HTMLElement,
      { kind: 'audio', id: 'a1', track: { id: 't1' } as never },
      () => undefined
    );

    adapter.pause();

    expect(pause).toHaveBeenCalled();
  });

  it('resumes through the service when the source asks to keep position', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    await adapter.attach(
      {} as HTMLElement,
      { kind: 'audio', id: 'a1', track: { id: 't1' } as never, resumePosition: true },
      () => undefined
    );

    await adapter.play();

    expect(playTrack).not.toHaveBeenCalled();
    expect(resumeCurrentTrack).toHaveBeenCalled();
  });

  it('stops only the track it owns', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    await adapter.attach(
      {} as HTMLElement,
      { kind: 'audio', id: 'a1', track: { id: 't1' } as never },
      () => undefined
    );

    adapter.stop();

    expect(stopIfCurrentTrack).toHaveBeenCalledWith('t1');
  });

  it('exposes the full audio capability set', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    expect(createDirectAudioAdapter().capabilities.queue).toBe(true);
  });
});
