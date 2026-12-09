import { db, type TrackRecord } from '@/storage/db/mediaDb';
import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { createOpfsObjectUrl } from '@/storage/opfs/opfsStorage';
import { usePlayerStore, type RepeatMode } from '@/stores/player-store';
import { pruneHistory } from './historyMaintenance';

/**
 * Persistent singleton audio playback service.
 * Owns one HTMLAudioElement across route transitions in the root client layout.
 * Never consumes YouTube streams (YouTube remains isolated in its official IFrame player).
 */
class AudioPlaybackService {
  private audio: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private lastPersistAt = 0;
  private sleepTimeout: number | null = null;
  private initialized = false;
  private expectingAutoplay = false;
  private localFilesCache = new Map<string, File>();
  private restoreHandler: ((track: TrackRecord) => void) | null = null;
  private pendingRestoreTrack: TrackRecord | null = null;

  setRestoreHandler(handler: ((track: TrackRecord) => void) | null): void {
    this.restoreHandler = handler;
    if (
      handler &&
      this.pendingRestoreTrack &&
      !usePlayerStore.getState().sourceKind &&
      !usePlayerStore.getState().currentSource
    ) {
      const track = this.pendingRestoreTrack;
      this.pendingRestoreTrack = null;
      handler(track);
    }
  }

  registerLocalFile(trackId: string, file: File): void {
    this.localFilesCache.set(trackId, file);
  }

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    const audio = new Audio();
    audio.preload = 'metadata';
    this.audio = audio;

    const isAudioActive = () => usePlayerStore.getState().sourceKind === 'audio';

    audio.addEventListener('loadstart', () => {
      if (!isAudioActive()) return;
      if (this.expectingAutoplay) {
        usePlayerStore.getState().patchState({ status: 'loading', lastError: null });
      }
    });
    audio.addEventListener('loadedmetadata', () => {
      if (!isAudioActive()) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const patch: Partial<ReturnType<typeof usePlayerStore.getState>> = {
        durationSeconds: dur,
      };
      if (audio.paused && !this.expectingAutoplay) {
        patch.status = 'paused';
      }
      usePlayerStore.getState().patchState(patch);
    });
    audio.addEventListener('waiting', () => {
      if (!isAudioActive()) return;
      if (!audio.paused) {
        usePlayerStore.getState().patchState({ status: 'buffering' });
      }
    });
    audio.addEventListener('playing', () => {
      if (!isAudioActive()) return;
      this.expectingAutoplay = false;
      usePlayerStore.getState().patchState({ status: 'playing', lastError: null });
      this.syncMediaSessionState('playing');
    });
    audio.addEventListener('pause', () => {
      if (!isAudioActive()) return;
      const current = usePlayerStore.getState().status;
      if (current !== 'ended' && current !== 'error') {
        usePlayerStore.getState().patchState({ status: 'paused' });
      }
      this.syncMediaSessionState('paused');
      void this.persistPlaybackState(true);
    });
    audio.addEventListener('durationchange', () => {
      if (!isAudioActive()) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      usePlayerStore.getState().patchState({ durationSeconds: dur });
      this.syncMediaSessionPosition();
    });
    audio.addEventListener('timeupdate', () => {
      if (!isAudioActive()) return;
      const pos = audio.currentTime || 0;
      usePlayerStore.getState().patchState({ positionSeconds: pos });
      const now = Date.now();
      if (now - this.lastPersistAt > 2500) {
        this.lastPersistAt = now;
        void this.persistPlaybackState(false);
        this.syncMediaSessionPosition();
      }
    });
    audio.addEventListener('ended', () => {
      if (!isAudioActive()) return;
      void this.handleTrackEnded();
    });
    audio.addEventListener('error', () => {
      if (!isAudioActive()) return;
      usePlayerStore.getState().patchState({
        status: 'error',
        lastError: 'Unable to play this audio source. Verify file availability or network connection.',
      });
      this.syncMediaSessionState('none');
    });

    window.addEventListener('pagehide', () => {
      void this.persistPlaybackState(true);
    });

    void this.restorePersistedSession();
  }

  private async restorePersistedSession(): Promise<void> {
    try {
      const tracks = await db.tracks.orderBy('createdAt').reverse().toArray();
      usePlayerStore.getState().setTracksMap(tracks);

      const saved = await db.playbackState.get('default');
      if (!saved) return;

      if (this.audio) {
        this.audio.volume = saved.volume ?? 0.9;
        this.audio.muted = saved.muted ?? false;
      }

      const currentTrack = saved.currentTrackId
        ? await db.tracks.get(saved.currentTrackId)
        : undefined;

      const storeState = usePlayerStore.getState();
      const otherSourceActive = Boolean(storeState.sourceKind || storeState.currentSource);

      usePlayerStore.getState().patchState({
        currentTrack: currentTrack ?? null,
        volume: saved.volume ?? 0.9,
        muted: saved.muted ?? false,
        repeat: saved.repeat ?? 'off',
        shuffle: saved.shuffle ?? false,
        queueIds: saved.queueTrackIds ?? [],
        originalQueueIds: saved.originalQueueTrackIds ?? [],
        queueIndex: saved.queueIndex ?? -1,
        ...(!otherSourceActive
          ? {
              positionSeconds: saved.positionSeconds ?? 0,
              durationSeconds: currentTrack?.durationSeconds ?? 0,
              status: currentTrack ? 'paused' : 'idle',
            }
          : {}),
      });

      if (currentTrack && !otherSourceActive) {
        await this.loadTrackSource(currentTrack, saved.positionSeconds ?? 0, false);
        const afterState = usePlayerStore.getState();
        if (!afterState.sourceKind && !afterState.currentSource) {
          if (this.restoreHandler) {
            this.restoreHandler(currentTrack);
          } else {
            this.pendingRestoreTrack = currentTrack;
          }
        }
      }
    } catch {
      // Ignore restore errors
    }
  }

  private revokeActiveObjectUrl() {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  private async resolvePlayableUrl(track: TrackRecord): Promise<string | null> {
    if (track.sourceType === 'opfs-file' && track.opfsKey) {
      const url = await createOpfsObjectUrl(track.opfsKey);
      if (url) {
        this.activeObjectUrl = url;
        return url;
      }
      return null;
    }

    if (track.sourceType === 'local-file') {
      const cachedFile = this.localFilesCache.get(track.id);
      if (cachedFile) {
        const url = URL.createObjectURL(cachedFile);
        this.activeObjectUrl = url;
        return url;
      }
      if (track.opfsKey) {
        const url = await createOpfsObjectUrl(track.opfsKey);
        if (url) {
          this.activeObjectUrl = url;
          return url;
        }
      }
    }

    return track.url ?? null;
  }

  private async loadTrackSource(
    track: TrackRecord,
    startAtSeconds = 0,
    autoplay = true
  ): Promise<void> {
    if (track.url && isYouTubeUrl(track.url)) {
      usePlayerStore.getState().patchState({
        status: 'error',
        lastError: 'YOUTUBE_OFFICIAL_PLAYER_ONLY: YouTube links cannot play in the Music engine.',
      });
      return;
    }

    if (!this.audio) this.init();
    if (!this.audio) return;

    this.expectingAutoplay = autoplay;
    this.revokeActiveObjectUrl();
    const resolvedUrl = await this.resolvePlayableUrl(track);
    if (!resolvedUrl) {
      this.expectingAutoplay = false;
      const activeKind = usePlayerStore.getState().sourceKind;
      if (autoplay || !activeKind || activeKind === 'audio') {
        usePlayerStore.getState().patchState({
          currentTrack: track,
          status: 'error',
          lastError: 'Local audio file is no longer cached in this browser session.',
        });
      }
      return;
    }

    this.audio.src = resolvedUrl;
    if (startAtSeconds > 0) {
      this.audio.currentTime = startAtSeconds;
    }

    this.registerMediaSession(track);

    if (autoplay) {
      try {
        await this.audio.play();
        const now = Date.now();
        await db.tracks.update(track.id, { lastPlayedAt: now }).catch(() => undefined);
        // Keyed by track so replaying a song bumps it instead of stacking duplicate rows.
        await db.history
          .put({
            id: `hist_${track.id}`,
            trackId: track.id,
            title: track.title,
            artist: track.artist,
            playedAt: now,
            positionSeconds: startAtSeconds,
          })
          .catch(() => undefined);
        await pruneHistory().catch(() => undefined);
      } catch {
        usePlayerStore.getState().patchState({
          status: 'paused',
          lastError: 'Tap Play to start audio playback.',
        });
      }
    }
  }

  async playTrack(
    track: TrackRecord,
    queue?: TrackRecord[],
    options?: { resumePosition?: boolean }
  ): Promise<void> {
    if (track.url && isYouTubeUrl(track.url)) {
      throw new Error('YOUTUBE_OFFICIAL_PLAYER_ONLY: YouTube URLs cannot play in Music.');
    }
    this.init();
    const state = usePlayerStore.getState();

    // If explicitly resuming the currently loaded paused track (e.g. after watching a video),
    // restore its audio session and Media Session without resetting positionSeconds back to 0.
    if (
      options?.resumePosition &&
      state.currentTrack?.id === track.id &&
      this.audio
    ) {
      this.registerMediaSession(track);
      const startAt = state.positionSeconds > 0 ? state.positionSeconds : 0;
      if (this.audio.src) {
        if (Math.abs((this.audio.currentTime || 0) - startAt) > 0.5) {
          this.audio.currentTime = startAt;
        }
        this.expectingAutoplay = true;
        await this.audio.play().catch(() => {
          this.expectingAutoplay = false;
          usePlayerStore.getState().patchState({
            status: 'blocked',
            lastError: 'Tap Play to start audio playback.',
          });
        });
        return;
      }
      await this.loadTrackSource(track, startAt, true);
      await this.persistPlaybackState(true);
      return;
    }

    let queueIds = state.queueIds;
    let originalQueueIds = state.originalQueueIds;
    let queueIndex = queueIds.indexOf(track.id);

    if (queue && queue.length > 0) {
      originalQueueIds = queue.map((t) => t.id);
      queueIds = state.shuffle
        ? [track.id, ...originalQueueIds.filter((id) => id !== track.id).sort(() => Math.random() - 0.5)]
        : [...originalQueueIds];
      queueIndex = queueIds.indexOf(track.id);
      state.setTracksMap(queue);
    } else if (queueIndex === -1) {
      queueIds = [...queueIds, track.id];
      originalQueueIds = [...originalQueueIds, track.id];
      queueIndex = queueIds.length - 1;
      usePlayerStore.setState((s) => ({
        tracksById: { ...s.tracksById, [track.id]: track },
      }));
    }

    usePlayerStore.getState().patchState({
      currentTrack: track,
      queueIds,
      originalQueueIds,
      queueIndex,
      positionSeconds: 0,
      durationSeconds: track.durationSeconds ?? 0,
      lastError: null,
    });

    await this.loadTrackSource(track, 0, true);
    await this.persistPlaybackState(true);
  }

  /**
   * Pause the audio element when handing off to another source (e.g. YouTube/video),
   * keeping currentTrack, queue, and position intact for manual resume later.
   */
  pauseForHandoff(): void {
    this.expectingAutoplay = false;
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
    this.syncMediaSessionState('none');
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = null;
      } catch {
        // Ignore read-only MediaSession environments
      }
    }
    void this.persistPlaybackState(true);
  }

  async resumeCurrentTrack(): Promise<void> {
    const state = usePlayerStore.getState();
    if (!state.currentTrack) return;
    await this.playTrack(state.currentTrack, undefined, { resumePosition: true });
  }

  async togglePlayPause(): Promise<void> {
    if (!this.audio) return;
    const state = usePlayerStore.getState();
    if (!state.currentTrack) return;

    if (this.audio.paused) {
      this.registerMediaSession(state.currentTrack);
      if (!this.audio.src) {
        await this.loadTrackSource(state.currentTrack, state.positionSeconds, true);
      } else {
        await this.audio.play().catch(() => {
          usePlayerStore.getState().patchState({
            status: 'blocked',
            lastError: 'Browser prevented playback; tap Play again.',
          });
        });
      }
    } else {
      this.audio.pause();
    }
  }

  seek(seconds: number): void {
    if (!this.audio) return;
    const rawDuration = this.audio.duration;
    const maxDuration =
      Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : seconds;
    const clamped = Math.max(0, Math.min(seconds, maxDuration));
    if (Number.isFinite(clamped)) {
      this.audio.currentTime = clamped;
      usePlayerStore.getState().patchState({ positionSeconds: clamped });
      this.syncMediaSessionPosition();
    }
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    if (this.audio) this.audio.volume = clamped;
    usePlayerStore.getState().patchState({ volume: clamped, muted: clamped === 0 });
    void this.persistPlaybackState(false);
  }

  toggleMute(): void {
    if (!this.audio) return;
    const next = !this.audio.muted;
    this.audio.muted = next;
    usePlayerStore.getState().patchState({ muted: next });
  }

  cycleRepeat(): void {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const current = usePlayerStore.getState().repeat;
    const next = order[(order.indexOf(current) + 1) % order.length];
    usePlayerStore.getState().patchState({ repeat: next });
    void this.persistPlaybackState(true);
  }

  toggleShuffle(): void {
    const state = usePlayerStore.getState();
    const nextShuffle = !state.shuffle;
    const currentId = state.currentTrack?.id;

    if (nextShuffle) {
      const rest = state.originalQueueIds.filter((id) => id !== currentId);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      const shuffled = currentId ? [currentId, ...rest] : rest;
      usePlayerStore.getState().patchState({
        shuffle: true,
        queueIds: shuffled,
        queueIndex: currentId ? 0 : -1,
      });
    } else {
      const restored = [...state.originalQueueIds];
      const nextIndex = currentId ? restored.indexOf(currentId) : -1;
      usePlayerStore.getState().patchState({
        shuffle: false,
        queueIds: restored,
        queueIndex: nextIndex,
      });
    }
    void this.persistPlaybackState(true);
  }

  addToQueue(track: TrackRecord, playNext = false): void {
    if (track.url && isYouTubeUrl(track.url)) {
      return;
    }
    const state = usePlayerStore.getState();
    usePlayerStore.setState((s) => ({
      tracksById: { ...s.tracksById, [track.id]: track },
    }));

    const filteredQueue = state.queueIds.filter((id) => id !== track.id);
    const filteredOrig = state.originalQueueIds.filter((id) => id !== track.id);

    if (playNext && state.queueIndex >= 0) {
      filteredQueue.splice(state.queueIndex + 1, 0, track.id);
      filteredOrig.splice(state.queueIndex + 1, 0, track.id);
    } else {
      filteredQueue.push(track.id);
      filteredOrig.push(track.id);
    }

    usePlayerStore.getState().patchState({
      queueIds: filteredQueue,
      originalQueueIds: filteredOrig,
    });
    void this.persistPlaybackState(true);
  }

  removeFromQueue(trackId: string): void {
    const state = usePlayerStore.getState();
    const queueIds = state.queueIds.filter((id) => id !== trackId);
    const originalQueueIds = state.originalQueueIds.filter((id) => id !== trackId);
    const currentId = state.currentTrack?.id;
    const queueIndex = currentId ? queueIds.indexOf(currentId) : -1;
    usePlayerStore.getState().patchState({ queueIds, originalQueueIds, queueIndex });
    void this.persistPlaybackState(true);
  }

  stopIfCurrentTrack(trackId: string): void {
    this.removeFromQueue(trackId);
    const state = usePlayerStore.getState();
    if (state.currentTrack?.id === trackId) {
      if (this.audio) {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      }
      this.revokeActiveObjectUrl();
      this.expectingAutoplay = false;
      usePlayerStore.getState().patchState({
        currentTrack: null,
        status: 'idle',
        positionSeconds: 0,
        durationSeconds: 0,
      });
      this.syncMediaSessionState('none');
      void this.persistPlaybackState(true);
    }
  }

  clearQueue(): void {
    const current = usePlayerStore.getState().currentTrack;
    usePlayerStore.getState().patchState({
      queueIds: current ? [current.id] : [],
      originalQueueIds: current ? [current.id] : [],
      queueIndex: current ? 0 : -1,
    });
    void this.persistPlaybackState(true);
  }

  async nextTrack(): Promise<void> {
    const state = usePlayerStore.getState();
    if (state.queueIds.length === 0) return;

    let nextIndex = state.queueIndex + 1;
    if (nextIndex >= state.queueIds.length) {
      if (state.repeat === 'all') {
        nextIndex = 0;
      } else {
        return;
      }
    }

    const nextId = state.queueIds[nextIndex];
    const track = state.tracksById[nextId] ?? (await db.tracks.get(nextId));
    if (!track) return;

    usePlayerStore.getState().patchState({
      currentTrack: track,
      currentSource:
        state.sourceKind === 'audio' ? { kind: 'audio', id: track.id, track } : state.currentSource,
      queueIndex: nextIndex,
      positionSeconds: 0,
      durationSeconds: track.durationSeconds ?? 0,
    });
    await this.loadTrackSource(track, 0, true);
    await this.persistPlaybackState(true);
  }

  async previousTrack(): Promise<void> {
    const state = usePlayerStore.getState();
    if (this.audio && this.audio.currentTime > 3) {
      this.seek(0);
      return;
    }
    if (state.queueIds.length === 0) return;

    let prevIndex = state.queueIndex - 1;
    if (prevIndex < 0) {
      prevIndex = state.repeat === 'all' ? state.queueIds.length - 1 : 0;
    }

    const prevId = state.queueIds[prevIndex];
    const track = state.tracksById[prevId] ?? (await db.tracks.get(prevId));
    if (!track) return;

    usePlayerStore.getState().patchState({
      currentTrack: track,
      currentSource:
        state.sourceKind === 'audio' ? { kind: 'audio', id: track.id, track } : state.currentSource,
      queueIndex: prevIndex,
      positionSeconds: 0,
      durationSeconds: track.durationSeconds ?? 0,
    });
    await this.loadTrackSource(track, 0, true);
    await this.persistPlaybackState(true);
  }

  setSleepTimer(minutes: number | null): void {
    if (this.sleepTimeout !== null) {
      window.clearTimeout(this.sleepTimeout);
      this.sleepTimeout = null;
    }
    if (!minutes || minutes <= 0) {
      usePlayerStore.getState().patchState({ sleepTimerEndsAt: null });
      return;
    }
    const ms = minutes * 60 * 1000;
    const endsAt = Date.now() + ms;
    usePlayerStore.getState().patchState({ sleepTimerEndsAt: endsAt });
    this.sleepTimeout = window.setTimeout(() => {
      if (this.audio && !this.audio.paused) {
        this.audio.pause();
      }
      usePlayerStore.getState().patchState({ sleepTimerEndsAt: null });
    }, ms);
  }

  private async handleTrackEnded(): Promise<void> {
    const state = usePlayerStore.getState();
    if (state.repeat === 'one' && this.audio) {
      this.audio.currentTime = 0;
      await this.audio.play().catch(() => undefined);
      return;
    }
    if (state.queueIndex + 1 < state.queueIds.length || state.repeat === 'all') {
      await this.nextTrack();
    } else {
      usePlayerStore.getState().patchState({ status: 'ended' });
      this.syncMediaSessionState('paused');
    }
  }

  private registerMediaSession(track: TrackRecord): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || 'TM Media',
        album: track.album || 'Local Library',
        artwork: track.artworkUrl
          ? [{ src: track.artworkUrl, sizes: '512x512', type: 'image/png' }]
          : [{ src: '/icons/pwa-512x512.png', sizes: '512x512', type: 'image/png' }],
      });

      const ms = navigator.mediaSession;
      ms.setActionHandler('play', () => void this.togglePlayPause());
      ms.setActionHandler('pause', () => void this.togglePlayPause());
      ms.setActionHandler('stop', () => {
        if (this.audio) {
          this.audio.pause();
          this.audio.currentTime = 0;
        }
      });
      ms.setActionHandler('previoustrack', () => void this.previousTrack());
      ms.setActionHandler('nexttrack', () => void this.nextTrack());
      ms.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset ?? 10;
        this.seek((this.audio?.currentTime ?? 0) - offset);
      });
      ms.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset ?? 10;
        this.seek((this.audio?.currentTime ?? 0) + offset);
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seek(details.seekTime);
        }
      });
    } catch {
      // Some browsers restrict specific Media Session handlers
    }
  }

  private syncMediaSessionState(state: MediaSessionPlaybackState): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore
    }
  }

  private syncMediaSessionPosition(): void {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function' ||
      !this.audio
    ) {
      return;
    }
    const duration = this.audio.duration;
    const position = this.audio.currentTime;
    if (Number.isFinite(duration) && duration > 0 && position >= 0 && position <= duration) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: this.audio.playbackRate || 1,
          position,
        });
      } catch {
        // Ignore invalid state errors
      }
    }
  }

  private async persistPlaybackState(immediate: boolean): Promise<void> {
    if (!immediate && !usePlayerStore.getState().currentTrack) return;
    const state = usePlayerStore.getState();
    await db.playbackState
      .put({
        id: 'default',
        currentTrackId: state.currentTrack?.id,
        positionSeconds: state.positionSeconds,
        volume: state.volume,
        muted: state.muted,
        repeat: state.repeat,
        shuffle: state.shuffle,
        queueTrackIds: state.queueIds,
        originalQueueTrackIds: state.originalQueueIds,
        queueIndex: state.queueIndex,
        updatedAt: Date.now(),
      })
      .catch(() => undefined);
  }
}

export const audioPlaybackService = new AudioPlaybackService();
