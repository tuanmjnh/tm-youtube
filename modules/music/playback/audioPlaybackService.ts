import { db, type TrackRecord } from '@/storage/db/mediaDb';
import { isHlsSource, attachHlsToElement, type HlsController } from '@/modules/player/adapters/hlsAudioAdapter';
import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { createOpfsObjectUrl } from '@/storage/opfs/opfsStorage';
import { usePlayerStore, type RepeatMode } from '@/stores/player-store';
import { pruneHistory } from './historyMaintenance';
import {
  applyMediaSessionMetadata,
  clearMediaSession,
  registerMediaSessionActions,
  setMediaSessionPlaybackState,
  updateMediaSessionPosition,
} from './mediaSessionController';

/**
 * Persistent singleton audio playback service.
 * Owns one HTMLAudioElement across route transitions in the root client layout.
 * Never consumes YouTube streams (YouTube remains isolated in its official IFrame player).
 */
class AudioPlaybackService {
  private audio: HTMLAudioElement | null = null;
  private hls: HlsController | null = null;
  private activeObjectUrl: string | null = null;
  private lastPersistAt = 0;
  private sleepTimeout: number | null = null;
  private initialized = false;
  private expectingAutoplay = false;
  private pendingSeekSeconds = 0;
  private sourceLoadToken = 0;
  private localFilesCache = new Map<string, File>();
  private restoreHandler: ((track: TrackRecord) => void) | null = null;
  private trackSwitchHandler: ((track: TrackRecord) => void) | null = null;
  private seekHandler: ((seconds: number) => void) | null = null;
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

  setTrackSwitchHandler(handler: ((track: TrackRecord) => void) | null): void {
    this.trackSwitchHandler = handler;
  }

  setSeekHandler(handler: ((seconds: number) => void) | null): void {
    this.seekHandler = handler;
  }

  registerLocalFile(trackId: string, file: File): void {
    this.localFilesCache.set(trackId, file);
  }

  /**
   * The one audio output element for the whole app document. HLS attaches to this same
   * element; no adapter or component creates another one.
   */
  getOrCreateAudioElement(): HTMLAudioElement | null {
    return this.audio;
  }

  private teardownHls(clearElement = false): void {
    if (!this.hls) return;
    try {
      this.hls.destroy();
    } catch {
      // Already destroyed by its own error path.
    }
    this.hls = null;
    if (clearElement && this.audio) {
      this.audio.removeAttribute('src');
      this.audio.load();
    }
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
      if (this.pendingSeekSeconds > 0 && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(this.pendingSeekSeconds, audio.duration);
        this.pendingSeekSeconds = 0;
      }
      this.pendingSeekSeconds = 0;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const patch: Partial<ReturnType<typeof usePlayerStore.getState>> = {
        durationSeconds: dur,
      };
      if (audio.paused && !this.expectingAutoplay) {
        patch.status = 'paused';
      }
      usePlayerStore.getState().patchState(patch);
      this.syncMediaSessionPosition();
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
      // Persist only. Never pause or dispose the element: the browser may keep playing
      // while the page is hidden, and that state must survive a restore.
      void this.persistPlaybackState(true);
    });

    window.addEventListener('pageshow', () => {
      if (!this.audio || usePlayerStore.getState().sourceKind !== 'audio') return;
      const state = usePlayerStore.getState();
      // Reconcile with the real element instead of blindly calling play().
      if (!this.audio.paused && state.status !== 'playing') {
        usePlayerStore.getState().patchState({ status: 'playing' });
        this.syncMediaSessionState('playing');
      } else if (this.audio.paused && state.status === 'playing') {
        usePlayerStore.getState().patchState({ status: 'paused' });
        this.syncMediaSessionState('paused');
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') return;
      // Persist the latest position; do not stop playback just because the tab is hidden.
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

    const loadToken = ++this.sourceLoadToken;
    this.expectingAutoplay = autoplay;
    this.pendingSeekSeconds = 0;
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

    this.teardownHls();
    if (isHlsSource(track) || resolvedUrl.toLowerCase().includes('.m3u8')) {
      try {
        const controller = await attachHlsToElement(this.audio, resolvedUrl, (message) => {
          if (this.sourceLoadToken !== loadToken) return;
          usePlayerStore.getState().patchState({ status: 'error', lastError: message });
          this.syncMediaSessionState('none');
        });
        if (loadToken !== this.sourceLoadToken) {
          controller.destroy();
          return;
        }
        this.hls = controller;
        if (startAtSeconds > 0) this.pendingSeekSeconds = startAtSeconds;
      } catch (error) {
        if (loadToken !== this.sourceLoadToken) return;
        this.expectingAutoplay = false;
        usePlayerStore.getState().patchState({
          status: 'error',
          lastError: error instanceof Error ? error.message : String(error),
        });
        return;
      }
    } else {
      this.audio.src = resolvedUrl;
      if (startAtSeconds > 0) {
        this.audio.currentTime = startAtSeconds;
      }
    }

    if (loadToken !== this.sourceLoadToken) return;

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
        this.expectingAutoplay = false;
        usePlayerStore.getState().patchState({
          status: 'blocked',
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
    this.teardownHls(true);
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
    this.syncMediaSessionState('none');
    clearMediaSession();
    void this.persistPlaybackState(true);
  }

  async resumeCurrentTrack(): Promise<void> {
    const state = usePlayerStore.getState();
    if (!state.currentTrack) return;
    await this.playTrack(state.currentTrack, undefined, { resumePosition: true });
  }

  /** Explicit play for Media Session / hardware controls. Never toggles. */
  async play(): Promise<void> {
    this.init();
    const state = usePlayerStore.getState();
    if (!this.audio || !state.currentTrack) return;

    this.registerMediaSession(state.currentTrack);
    if (!this.audio.src && !this.hls) {
      await this.loadTrackSource(state.currentTrack, state.positionSeconds, true);
      return;
    }
    this.expectingAutoplay = true;
    try {
      await this.audio.play();
    } catch {
      this.expectingAutoplay = false;
      usePlayerStore.getState().patchState({
        status: 'blocked',
        lastError: 'Browser prevented playback; tap Play again.',
      });
    }
  }

  /** Explicit pause for Media Session / hardware controls. Never toggles. */
  pause(): void {
    this.expectingAutoplay = false;
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
  }

  async togglePlayPause(): Promise<void> {
    if (!this.audio) return;
    if (this.audio.paused) {
      await this.play();
    } else {
      this.pause();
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

  setMuted(muted: boolean): void {
    if (this.audio) this.audio.muted = muted;
    usePlayerStore.getState().patchState({ muted });
  }

  getCurrentTrackId(): string | undefined {
    return usePlayerStore.getState().currentTrack?.id;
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
      this.sourceLoadToken += 1;
      this.teardownHls(true);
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
      clearMediaSession();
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

    if (this.trackSwitchHandler) {
      usePlayerStore.getState().patchState({ queueIndex: nextIndex });
      this.trackSwitchHandler(track);
      return;
    }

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
    const activePosition =
      this.audio && !this.audio.paused && this.audio.src
        ? this.audio.currentTime
        : state.positionSeconds;
    if (activePosition > 3) {
      if (this.seekHandler) {
        this.seekHandler(0);
      } else {
        this.seek(0);
      }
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

    if (this.trackSwitchHandler) {
      usePlayerStore.getState().patchState({ queueIndex: prevIndex });
      this.trackSwitchHandler(track);
      return;
    }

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
    applyMediaSessionMetadata(track);
    registerMediaSessionActions({
      play: () => this.play(),
      pause: () => this.pause(),
      stop: () => {
        if (this.audio) {
          this.audio.pause();
          this.audio.currentTime = 0;
        }
        this.syncMediaSessionState('none');
      },
      previous: () => this.previousTrack(),
      next: () => this.nextTrack(),
      seek: (seconds) => this.seek(seconds),
      getPosition: () => this.audio?.currentTime ?? 0,
      getDuration: () => this.audio?.duration ?? 0,
    });
  }

  private syncMediaSessionState(state: MediaSessionPlaybackState): void {
    setMediaSessionPlaybackState(state);
  }

  private syncMediaSessionPosition(): void {
    if (!this.audio) return;
    updateMediaSessionPosition(
      () => this.audio?.currentTime ?? 0,
      () => this.audio?.duration ?? 0,
      this.audio.playbackRate || 1
    );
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
