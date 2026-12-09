# Unified Player Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One player shell at app root that renders YouTube (official IFrame), audio (native + hls.js), and video (native + hls.js) through a single coordinator, with YouTube viewing in-place at `/?v=<id>`.

**Architecture:** A zustand-backed `playerCoordinator` singleton owns the selected `PlaybackSource` and exactly one live `PlaybackAdapter`. Adapters wrap what already exists: `audioPlaybackService` (queue/repeat/shuffle/sleep/MediaSession/OPFS untouched), `attachStandaloneVideoSource`, and a new YouTube IFrame adapter. In-place viewing renders a theater panel above the home feed; `/youtube/watch/[id]` becomes a redirect.

**Tech Stack:** Next.js 15 App Router (client components), React 19, zustand, `hls.js` 1.7.4 (already installed, dynamic import only), YouTube IFrame Player API, vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-unified-player-design.md`

## Global Constraints

- `hls.js` must stay a **dynamic** `import()` inside the adapter that needs it. It must not appear in the main bundle.
- No new dependencies. No Video.js. No Playwright.
- No YouTube URL may enter the audio queue, `audioPlaybackService`, or the OPFS music library.
- Status `playing` is only set from a real `playing`/`PLAYING` event — never optimistically in `play()`.
- Every adapter surface: YouTube embed keeps its official controls and a visible viewport of **at least 200×200 px** (16:9 box).
- Client-only: adapters touch `window`/`document`, so they are only imported from `'use client'` modules.
- `audioPlaybackService` public API must not change (other pages call `playTrack`, `togglePlayPause`, `seek`, `nextTrack`, `previousTrack`, `toggleShuffle`, `cycleRepeat`, `setSleepTimer`, `setVolume`, `toggleMute`, `addToQueue`, `removeFromQueue`, `clearQueue`, `stopIfCurrentTrack`, `registerLocalFile`).
- Locale copy goes through `useT()`; do not hardcode user-facing English strings in new UI (player-chrome labels inside `global-audio-player.tsx` are pre-existing and stay).

## Review Focus

- **Selecting audio while YouTube is open.** A person expects the YouTube video to stop, not to keep playing invisibly behind the dock. The coordinator must destroy the embed before attaching audio.
- **Autoplay blocked.** Safari/iOS and Chrome without a gesture reject `playVideo()`. A person expects an obvious Play button and a state that is not "playing". Never muted-autoplay around it.
- **Back/Forward with `?v=`.** A person expects the previous video to come back, and expects `?q=` to survive a `?v=` change.
- **Selection while a video is already loaded.** A person expects the same player to switch videos instantly, not a blank iframe or a duplicated YouTube player instance.
- **Non-embeddable / made-for-kids video.** A person expects a clear "Open in YouTube" path instead of an infinite spinner; the watch page already handled `embeddable === false`, and that behavior must survive the port.

---

### Task 1: Playback domain types and store fields

**Files:**
- Create: `modules/player/domain/playbackSource.ts`
- Create: `modules/player/domain/playbackAdapter.ts`
- Modify: `stores/player-store.ts` (whole file, 58 lines)
- Test: `tests/player-domain.test.ts`

**Interfaces:**
- Produces:
  - `PlaybackSource` (union `youtube-embed` | `audio` | `video`)
  - `PlaybackStatus` (`idle|loading|buffering|playing|paused|ended|blocked|error`)
  - `MediaCapabilities = { seek: boolean; volume: boolean; mute: boolean; queue: boolean; repeat: boolean; shuffle: boolean; sleepTimer: boolean }`
  - `PlaybackAdapter` with `attach(host, source)`, `play()`, `pause()`, `stop()`, `seek?`, `setVolume?`, `setMuted?`, `destroy()`
  - `AdapterEvent` (`status` | `progress` | `error`)
  - `usePlayerStore` gains `sourceKind: PlaybackSource['kind'] | null` and `capabilities: MediaCapabilities | null`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/player-domain.test.ts
import { describe, expect, it } from 'vitest';
import { capabilityFor } from '@/modules/player/domain/playbackSource';

describe('Playback capabilities per source kind', () => {
  it('gives YouTube the official player surface only, no queue or repeat', () => {
    expect(capabilityFor('youtube-embed')).toEqual({
      seek: true, volume: true, mute: true,
      queue: false, repeat: false, shuffle: false, sleepTimer: false,
    });
  });

  it('gives audio the full local engine', () => {
    expect(capabilityFor('audio')).toEqual({
      seek: true, volume: true, mute: true,
      queue: true, repeat: true, shuffle: true, sleepTimer: true,
    });
  });

  it('gives video no queue, repeat, shuffle or sleep timer', () => {
    expect(capabilityFor('video')).toEqual({
      seek: true, volume: true, mute: true,
      queue: false, repeat: false, shuffle: false, sleepTimer: false,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/player-domain.test.ts`
Expected: FAIL — cannot resolve `@/modules/player/domain/playbackSource`.

- [ ] **Step 3: Implement the domain modules**

`modules/player/domain/playbackSource.ts`:

```ts
import type { TrackRecord } from '@/storage/db/mediaDb';
import type { StandaloneVideoTarget } from '@/modules/video/components/standalone-video-modal';

export type PlaybackStatus =
  | 'idle' | 'loading' | 'buffering' | 'playing' | 'paused' | 'ended' | 'blocked' | 'error';

export type PlaybackSource =
  | { kind: 'youtube-embed'; id: string; videoId: string; title: string; thumbnailUrl?: string; channelTitle?: string; madeForKids?: boolean }
  | { kind: 'audio'; id: string; track: TrackRecord }
  | { kind: 'video'; id: string; target: StandaloneVideoTarget };

export interface MediaCapabilities {
  seek: boolean; volume: boolean; mute: boolean;
  queue: boolean; repeat: boolean; shuffle: boolean; sleepTimer: boolean;
}

export function capabilityFor(kind: PlaybackSource['kind']): MediaCapabilities {
  const local = kind === 'audio';
  return { seek: true, volume: true, mute: true, queue: local, repeat: local, shuffle: local, sleepTimer: local };
}
```

`modules/player/domain/playbackAdapter.ts`:

```ts
import type { MediaCapabilities, PlaybackSource, PlaybackStatus } from './playbackSource';

export type AdapterEvent =
  | { type: 'status'; status: PlaybackStatus }
  | { type: 'progress'; positionSeconds: number; durationSeconds: number }
  | { type: 'error'; message: string };

export interface PlaybackAdapter {
  readonly kind: PlaybackSource['kind'];
  readonly capabilities: MediaCapabilities;
  attach(host: HTMLElement, source: PlaybackSource, emit: (e: AdapterEvent) => void): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  seek?(seconds: number): void;
  setVolume?(volume: number): void;
  setMuted?(muted: boolean): void;
  destroy(): void;
}
```

Then in `stores/player-store.ts`: add `blocked` to the `PlaybackStatus` union (re-export the type from the domain module instead of redeclaring it, to keep one union), and add to `PlayerStoreState`:

```ts
sourceKind: PlaybackSource['kind'] | null;
capabilities: MediaCapabilities | null;
```

with defaults `sourceKind: null, capabilities: null`. Keep every existing field and function.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/player-domain.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck**

Run: `pnpm typecheck`
Expected: no errors. `audioPlaybackService` still compiles because `paused`/`playing` are still in the union.

- [ ] **Step 6: Commit**

```bash
git add modules/player/domain tests/player-domain.test.ts stores/player-store.ts
git commit -m "feat(player): playback source, adapter and capability types"
```

---

### Task 2: Coordinator with single-adapter invariant

**Files:**
- Create: `modules/player/controller/playerCoordinator.ts`
- Test: `tests/player-coordinator.test.ts`

**Interfaces:**
- Consumes: `PlaybackAdapter`, `AdapterEvent`, `capabilityFor` from Task 1.
- Produces:
  - `registerAdapterFactory(kind, factory)` where `factory: () => PlaybackAdapter`
  - `selectSource(source: PlaybackSource): Promise<void>`
  - `stopPlayback(): void`
  - `togglePlayback(): Promise<void>`
  - `getActiveAdapter(): PlaybackAdapter | null` (tests only)
  - `setHostElement(el: HTMLElement | null): void`

The coordinator is engine-agnostic. Adapters are registered at import time by `components/player/player-host.tsx` (Task 5), so the coordinator module stays free of `window` access at import.

- [ ] **Step 1: Write the failing test**

```ts
// tests/player-coordinator.test.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayerCoordinator } from '@/modules/player/controller/playerCoordinator';
import type { PlaybackAdapter } from '@/modules/player/domain/playbackAdapter';

function fakeAdapter(kind: 'audio' | 'video', log: string[]): PlaybackAdapter {
  return {
    kind,
    capabilities: { seek: true, volume: true, mute: true, queue: false, repeat: false, shuffle: false, sleepTimer: false },
    attach: async () => { log.push(`${kind}:attach`); },
    play: async () => { log.push(`${kind}:play`); },
    pause: () => { log.push(`${kind}:pause`); },
    stop: () => { log.push(`${kind}:stop`); },
    destroy: () => { log.push(`${kind}:destroy`); },
  };
}

describe('player coordinator', () => {
  let log: string[];

  beforeEach(() => { log = []; });

  it('stops and destroys the previous adapter before starting the next', async () => {
    const c = createPlayerCoordinator();
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));
    c.registerAdapterFactory('video', () => fakeAdapter('video', log));

    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });
    await c.selectSource({ kind: 'video', id: 'v1', target: { title: 'x', src: 'https://example.com/a.mp4' } });

    expect(log).toEqual([
      'audio:attach', 'audio:play',
      'audio:stop', 'audio:destroy',
      'video:attach', 'video:play',
    ]);
    expect(c.getActiveAdapter()?.kind).toBe('video');
  });

  it('reports blocked instead of playing when play() rejects', async () => {
    const c = createPlayerCoordinator();
    c.setHostElement({} as HTMLElement);
    c.registerAdapterFactory('audio', () => ({
      ...fakeAdapter('audio', log),
      play: async () => { throw new Error('NotAllowedError'); },
    }));

    await c.selectSource({ kind: 'audio', id: 'a1', track: {} as never });

    expect(c.snapshot().status).toBe('blocked');
  });

  it('has no adapter until something is selected', () => {
    const c = createPlayerCoordinator();
    expect(c.getActiveAdapter()).toBeNull();
    expect(c.snapshot().status).toBe('idle');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/player-coordinator.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `createPlayerCoordinator()` and export a singleton**

```ts
export function createPlayerCoordinator() { /* returns the object below */ }
export const playerCoordinator = createPlayerCoordinator();
```

Internal state: `host: HTMLElement | null`, `active: { adapter, source } | null`, `factories: Map<kind, () => PlaybackAdapter>`.

`selectSource(source)`:
0. If `active` matches the same `kind` and `source.id` → return immediately (no re-attach; `app/page.tsx` and a card click both select the same video).
1. If `active` exists → `active.adapter.stop()` then `active.adapter.destroy()`, set `active = null`.
2. `patchState({ sourceKind: source.kind, capabilities: capabilityFor(source.kind), status: 'loading', lastError: null })`.
3. `factory = factories.get(source.kind)`; if missing → status `error` with `lastError: 'No playback engine for ${kind}'`, return.
4. `adapter = factory()`; `await adapter.attach(host, source, emit)`.
5. `try { await adapter.play(); } catch { patchState({ status: 'blocked' }) }`.
6. `active = { adapter, source }`.

`emit` maps adapter events straight onto the store: `status` → `{ status }`, `progress` → `{ positionSeconds, durationSeconds }`, `error` → `{ status: 'error', lastError: message }`.

`stopPlayback()`: `stop()` + `destroy()` + `active = null` + `patchState({ status: 'idle', sourceKind: null, capabilities: null })`.

`togglePlayback()`: if `active` → `adapter.pause()` and `patchState({status:'paused'})`, else `adapter.play()`.

`snapshot()` returns the store state for tests: `usePlayerStore.getState()`.

- [ ] **Step 4: Add the same-source guard test**

Append to `tests/player-coordinator.test.ts`:

```ts
it('does not restart the same source twice', async () => {
  const c = createPlayerCoordinator();
  c.setHostElement({} as HTMLElement);
  c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));
  const s = { kind: 'audio' as const, id: 'a1', track: {} as never };
  await c.selectSource(s);
  await c.selectSource(s);
  expect(log).toEqual(['audio:attach', 'audio:play']);
});
```

Run: `pnpm vitest run tests/player-coordinator.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Verify test 4 fails without the guard, then commit**

Temporarily delete step 0 of `selectSource`, re-run: the new test must FAIL with duplicate `attach`/`play` logs. Restore the guard.

```bash
git add modules/player/controller tests/player-coordinator.test.ts
git commit -m "feat(player): coordinator with single-adapter invariant"
```

---

### Task 3: Audio adapter (bridge to `audioPlaybackService`)

**Files:**
- Create: `modules/player/adapters/directAudioAdapter.ts`
- Modify: `modules/music/playback/audioPlaybackService.ts:57-60` (only the `play` handler)
- Test: `tests/player-audio-adapter.test.ts`

**Interfaces:**
- Consumes: `PlaybackAdapter` (Task 1), `audioPlaybackService`.
- Produces: `createDirectAudioAdapter(): PlaybackAdapter`.

No new engine. `attach()` is a no-op (the service owns its `<audio>` element and its `window` listeners); `play()` calls `audioPlaybackService.playTrack(track)`; `pause()` calls `togglePlayPause()` only when the element is not paused; `stop()` calls `stopIfCurrentTrack(track.id)`; `seek/setVolume` forward. Events are already written to the same store by the service, so `attach` passes `emit` through but does not need to translate — the coordinator's `emit` and the service both write the same store fields, and the service's writes win because they are real media events.

- [ ] **Step 1: Write the failing test**

```ts
// tests/player-audio-adapter.test.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const playTrack = vi.fn(async () => undefined);
const stopIfCurrentTrack = vi.fn();
const seek = vi.fn();

vi.mock('@/modules/music/playback/audioPlaybackService', () => ({
  audioPlaybackService: {
    playTrack, stopIfCurrentTrack, seek,
    togglePlayPause: vi.fn(), setVolume: vi.fn(), toggleMute: vi.fn(),
  },
}));

describe('direct audio adapter', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('plays through the existing audio service', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    const track = { id: 't1', title: 'T' };

    await adapter.attach({} as HTMLElement, { kind: 'audio', id: 'a1', track: track as never }, () => undefined);
    await adapter.play();

    expect(playTrack).toHaveBeenCalledWith(track);
  });

  it('refuses a non-audio source instead of throwing later', async () => {
    const { createDirectAudioAdapter } = await import('@/modules/player/adapters/directAudioAdapter');
    const adapter = createDirectAudioAdapter();
    await expect(
      adapter.attach({} as HTMLElement, { kind: 'youtube-embed', id: 'y', videoId: 'y', title: 'y' }, () => undefined)
    ).rejects.toThrow(/only handles audio/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/player-audio-adapter.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the adapter**

`attach` throws `new Error('directAudioAdapter only handles audio sources.')` for a non-`audio` source, stores the source, and does nothing else. `play()` → `await audioPlaybackService.playTrack(source.track)`. `pause()` → `audioPlaybackService.togglePlayPause()` **only if** `usePlayerStore.getState().status === 'playing' || 'buffering'`. `stop()` → `stopIfCurrentTrack(track.id)`. `seek`/`setVolume` forward. `destroy()` → no-op (the service is a singleton and outlives the adapter). `capabilities = capabilityFor('audio')`.

- [ ] **Step 4: Fix the premature `playing` in the service**

In `audioPlaybackService.ts`, delete the `play` listener that sets `status: 'playing'`, and keep `playing`:

```ts
audio.addEventListener('playing', () => {
  this.expectingAutoplay = false;
  usePlayerStore.getState().patchState({ status: 'playing', lastError: null });
  this.syncMediaSessionState('playing');
});
```

(The removed `play` handler also called `syncMediaSessionState('playing')`; the `playing` handler already does it.)

- [ ] **Step 5: Run tests and existing audio tests**

Run: `pnpm vitest run tests/player-audio-adapter.test.ts tests/audio-and-feed-safety.test.ts`
Expected: PASS. If `audio-and-feed-safety.test.ts` asserted that `play` sets status, update the assertion to the `playing` event; otherwise leave it.

- [ ] **Step 6: Commit**

```bash
git add modules/player/adapters/directAudioAdapter.ts modules/music/playback/audioPlaybackService.ts tests/player-audio-adapter.test.ts
git commit -m "feat(player): audio adapter over existing playback service"
```

---

### Task 4: Video adapter and HLS audio

**Files:**
- Create: `modules/player/adapters/htmlVideoAdapter.ts`
- Create: `modules/player/adapters/hlsAudioAdapter.ts`
- Create: `modules/player/adapters/hlsLoader.ts`
- Test: `tests/player-hls-adapter.test.ts`

**Interfaces:**
- Consumes: `attachStandaloneVideoSource` from `modules/video/playback/hlsVideoAdapter.ts`; `createDirectAudioAdapter` (Task 3).
- Produces:
  - `createHtmlVideoAdapter(): PlaybackAdapter`
  - `createHlsAudioAdapter(): PlaybackAdapter`
  - `isHlsSource(track: TrackRecord): boolean`

`hlsLoader.ts` is the single place that touches `hls.js`, so both adapters share one lazy import:

```ts
export async function loadHls() {
  const mod = await import('hls.js');
  return mod.default;
}
```

`isHlsSource(track)` returns `track.sourceType === 'hls-audio'` or `track.url?.toLowerCase().includes('.m3u8') === true`.

`directAudioAdapter` owns the branch: its `getEngine(track)` returns the HLS engine when `isHlsSource(track)`, otherwise the existing service. `hlsAudioAdapter.ts` exports `isHlsSource` and `createHlsAudioEngine(host, track, emit)` (not a `PlaybackAdapter`); `player-host.tsx` registers only three kinds (`audio`, `video`, `youtube-embed`).

- [ ] **Step 1: Write the failing test**

```ts
// tests/player-hls-adapter.test.ts
import { describe, expect, it } from 'vitest';
import { isHlsSource } from '@/modules/player/adapters/hlsAudioAdapter';

describe('HLS detection', () => {
  it('detects the hls-audio source type', () => {
    expect(isHlsSource({ sourceType: 'hls-audio', url: 'https://x/y' } as never)).toBe(true);
  });

  it('detects an .m3u8 URL regardless of source type', () => {
    expect(isHlsSource({ sourceType: 'direct-audio', url: 'https://x/a.M3U8' } as never)).toBe(true);
  });

  it('does not treat a plain mp3 as HLS', () => {
    expect(isHlsSource({ sourceType: 'direct-audio', url: 'https://x/a.mp3' } as never)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/player-hls-adapter.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `hlsLoader.ts` and the HLS engine**

`hlsAudioAdapter.ts` exports `createHlsAudioEngine(host, track, emit)` returning `{ play, pause, seek, setVolume, destroy }`. When `isHlsSource(track)` is true:
- creates a `<audio>` element appended to the host,
- `const Hls = await loadHls()`,
- if `Hls.isSupported()` → `new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 })`, `loadSource(track.url)`, `attachMedia(audioEl)`, and wire `MANIFEST_PARSED` → `emit({type:'status',status:'loading'})`, `Hls.Events.ERROR` fatal → `emit({type:'error', message})`, and the element's `playing`/`pause`/`timeupdate`/`ended` events into `emit`,
- else if the element can play `application/vnd.apple.mpegurl` → `audioEl.src = url` (native Safari HLS),
- else `emit({type:'error', message:'HLS audio is not supported in this browser.'})`.
- `destroy()` must call `hls?.destroy()` and remove the element.

Do not set `audioEl.crossOrigin` — HLS segments are CORS-enabled by the provider and setting it can break non-CORS streams the app already plays.

- [ ] **Step 4: Implement `htmlVideoAdapter.ts`**

`attach(host, source)` requires `source.kind === 'video'`; creates a `<video playsInline controls>` sized `w-full h-full` inside a `aspect-video` container created in the host, then:

```ts
const src = target.src ?? (target.opfsKey ? await createOpfsObjectUrl(target.opfsKey) : '');
if (!src) throw new Error('Video source is unavailable.');
this.session = await attachStandaloneVideoSource(videoEl, {
  src,
  isHls: target.isHls ?? src.includes('.m3u8'),
  onError: (message) => emit({ type: 'error', message }),
});
```

Wire `playing`/`pause`/`timeupdate`/`ended` to `emit`. `play()` → `await videoEl.play()`. `pause()` → `videoEl.pause()`. `stop()`/`destroy()` → `session?.destroy()`, `videoEl.remove()`.

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run tests/player-hls-adapter.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 6: Confirm hls.js is still lazy**

Run: `pnpm build` and check that no `hls` chunk is loaded by `/` in the build output's route manifest. On Windows the build may fail at the final `standalone` copy step with `EPERM`; `✓ Compiled successfully` plus one `hls.js` chunk emitted (not in the initial `page` chunk) is the pass condition. Record the chunk name in the commit body.

- [ ] **Step 7: Commit**

```bash
git add modules/player/adapters tests/player-hls-adapter.test.ts
git commit -m "feat(player): video and HLS audio adapters with lazy hls.js"
```

---

### Task 5: YouTube IFrame adapter

**Files:**
- Create: `modules/player/adapters/youtubeIframeAdapter.ts`
- Create: `modules/player/adapters/youtubeApiLoader.ts`
- Modify: `modules/youtube/utils/youtubeFormat.ts:34-40` (embed URL gains nothing new; instead add `youtubeEmbedOrigin`)
- Test: `tests/player-youtube-adapter.test.ts`

**Interfaces:**
- Consumes: `PlaybackAdapter`, `PlaybackSource`.
- Produces:
  - `loadYouTubeIframeApi(): Promise<typeof window.YT>`
  - `createYouTubeIframeAdapter(): PlaybackAdapter`
  - `youtubeEmbedOrigin(): string` → `'https://www.youtube.com'`

- [ ] **Step 1: Write the failing test**

```ts
// tests/player-youtube-adapter.test.ts
import { describe, expect, it } from 'vitest';
import { youtubeEmbedOrigin, mapPlayerState } from '@/modules/player/adapters/youtubeIframeAdapter';

describe('YouTube adapter mapping', () => {
  it('maps the official player states to our status union', () => {
    expect(mapPlayerState(-1)).toBe('loading');
    expect(mapPlayerState(0)).toBe('ended');
    expect(mapPlayerState(1)).toBe('playing');
    expect(mapPlayerState(2)).toBe('paused');
    expect(mapPlayerState(3)).toBe('buffering');
    expect(mapPlayerState(5)).toBe('loading');
  });

  it('uses the official embed origin', () => {
    expect(youtubeEmbedOrigin()).toBe('https://www.youtube.com');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/player-youtube-adapter.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `youtubeApiLoader.ts`**

Append a single `<script src="https://www.youtube.com/iframe_api">` if not present, resolve when `window.onYouTubeIframeAPIReady` fires; if `window.YT?.Player` already exists, resolve immediately. Keep a module-level promise so repeated selection does not inject twice.

- [ ] **Step 4: Implement `youtubeIframeAdapter.ts`**

```ts
export function mapPlayerState(state: number): PlaybackStatus {
  switch (state) {
    case 1: return 'playing';
    case 2: return 'paused';
    case 3: return 'buffering';
    case 0: return 'ended';
    default: return 'loading';
  }
}
export function youtubeEmbedOrigin() { return 'https://www.youtube.com'; }
```

`attach(host, source)`:
- require `kind === 'youtube-embed'`;
- create a `div` inside host with `aspect-video min-h-[200px] min-w-[200px] w-full`;
- `const YT = await loadYouTubeIframeApi()`;
- `player = new YT.Player(div, { videoId, host: youtubeEmbedOrigin(), playerVars: { rel: 0, modestbranding: 1, enablejsapi: 1, playsinline: 1, origin: window.location.origin }, events: { onReady, onStateChange, onError, onAutoplayBlocked } })`;
- `onReady` → `emit({type:'status',status:'loading'})` (do **not** call `playVideo()` here; the coordinator calls `play()`);
- `onStateChange` → `emit({type:'status',status: mapPlayerState(e.data)})`; on `playing` also `lastError: null`;
- `onError` → `emit({type:'error', message: 'YouTube player error (' + code + ')'})`;
- `onAutoplayBlocked` → `emit({type:'status',status:'blocked'})`.

`play()` → `player.playVideo()`; wrap in `try/catch` and rethrow so the coordinator marks `blocked`. `pause()` → `pauseVideo()`. `seek` → `player.seekTo(s, true)`. `setVolume` → `player.setVolume(v * 100)`. `setMuted` → `muted ? player.mute() : player.unMute()`. `stop()`/`destroy()` → `player.destroy()`, remove the div.

`loadVideoById` path: expose an internal `selectVideo(id)` that the adapter uses when `attach` is called again on the **same** host with a different video, so a video switch does not rebuild the iframe. Simplest correct version: coordinator always destroys and re-attaches; only add `selectVideo` if the DevTools check in Task 8 shows a lost-playback/duplicate-player bug. Do not build it speculatively.

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run tests/player-youtube-adapter.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add modules/player/adapters/youtubeIframeAdapter.ts modules/player/adapters/youtubeApiLoader.ts tests/player-youtube-adapter.test.ts
git commit -m "feat(player): official YouTube IFrame adapter"
```

---

### Task 6: Player host mounted once in the app shell

**Files:**
- Create: `components/player/player-host.tsx`
- Modify: `components/app-shell/app-shell.tsx:440-458` (mount host above `<main>`, hide audio dock when a video source is active)
- Modify: `components/media/global-audio-player.tsx:53` (return `null` when `sourceKind` is `youtube-embed` or `video`)
- Test: manual + `tests/player-domain.test.ts` (already covers capabilities)

**Interfaces:**
- Consumes: coordinator, all three adapter factories.
- Produces: `<PlayerHost />` — registers factories once, sets the host element, renders the active surface.

- [ ] **Step 1: Implement `components/player/player-host.tsx`**

```tsx
'use client';

import * as React from 'react';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { createDirectAudioAdapter } from '@/modules/player/adapters/directAudioAdapter';
import { createHlsAudioAdapter } from '@/modules/player/adapters/hlsAudioAdapter';
import { createHtmlVideoAdapter } from '@/modules/player/adapters/htmlVideoAdapter';
import { createYouTubeIframeAdapter } from '@/modules/player/adapters/youtubeIframeAdapter';
import { usePlayerStore } from '@/stores/player-store';

let registered = false;

export function PlayerHost() {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const status = usePlayerStore((s) => s.status);
  const lastError = usePlayerStore((s) => s.lastError);

  if (!registered) {
    registered = true;
    playerCoordinator.registerAdapterFactory('audio', createDirectAudioAdapter);
    playerCoordinator.registerAdapterFactory('video', createHtmlVideoAdapter);
    playerCoordinator.registerAdapterFactory('youtube-embed', createYouTubeIframeAdapter);
  }

  React.useEffect(() => {
    playerCoordinator.setHostElement(hostRef.current);
    return () => playerCoordinator.setHostElement(null);
  }, []);

  if (!sourceKind) return null;

  const showBlocked = status === 'blocked';

  return (
    <div className="mx-auto w-full max-w-[1440px] 2xl:max-w-[1800px] px-4 pt-4 md:px-6">
      {showBlocked && (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span>Playback was blocked by the browser.</span>
          <button
            type="button"
            className="rounded-[6px] border border-border px-2 py-1 font-medium text-foreground"
            onClick={() => void playerCoordinator.togglePlayback()}
          >
            Play
          </button>
        </div>
      )}
      {status === 'error' && lastError && (
        <p className="mb-2 text-xs text-destructive">{lastError}</p>
      )}
      <div ref={hostRef} className="w-full overflow-hidden rounded-[12px] border border-border bg-black" />
    </div>
  );
}
```

`hlsAudioAdapter` is not registered as its own kind: `createDirectAudioAdapter` decides internally. `createHlsAudioAdapter` exists for the HLS branch used by that factory (Task 4), so it is imported by `directAudioAdapter` instead of here. **Adjust:** remove the `hlsAudioAdapter` import from `player-host.tsx`, and in Task 3's `directAudioAdapter.play()`, branch on `isHlsSource(track)` → delegate to the HLS path. If that makes `directAudioAdapter.play()` return before the HLS element plays, keep the two-step: `getEngine(track)` returns either the direct service or the HLS engine.

- [ ] **Step 2: Mount it**

In `app-shell.tsx`, render `<PlayerHost />` just before `<main className="scroll-region">`.

- [ ] **Step 3: Hide the audio dock for video sources**

In `global-audio-player.tsx`, after `const currentTrack = ...`:

```ts
const sourceKind = usePlayerStore((s) => s.sourceKind);
if (!currentTrack) return null;
if (sourceKind === 'youtube-embed' || sourceKind === 'video') return null;
```

- [ ] **Step 4: Verify by hand**

`pnpm dev:local` (port 5003). In DevTools console:
```js
const m = await import('/_next/static/chunks/...') // not needed — see Step 5
```
Instead: play a local library track (audio) → dock appears, theater stays empty. Then open `/?v=aqz-KE-bpKQ` → theater appears, dock hidden. Close `?v=` → dock comes back. If it does not, the coordinator is not stopping the audio adapter; fix `selectSource`.

- [ ] **Step 5: Typecheck and lint**

Run: `pnpm typecheck && pnpm lint`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add components/player/player-host.tsx components/app-shell/app-shell.tsx components/media/global-audio-player.tsx
git commit -m "feat(player): mount unified player host in app shell"
```

---

### Task 7: In-place YouTube viewing at `/?v=`

**Files:**
- Create: `components/shared/youtube/youtube-theater.tsx`
- Modify: `modules/youtube/utils/youtubeFormat.ts:22-24`
- Modify: `app/page.tsx`
- Modify: `app/youtube/watch/[videoId]/page.tsx` → replace whole file with a redirect
- Modify: `components/shared/youtube/youtube-discovery.tsx:77-100,154`
- Test: `tests/youtube-watch-href.test.ts`

**Interfaces:**
- Consumes: `youtubeWatchHref`, `playerCoordinator.selectSource`, `useSearchParams`.
- Produces: `<YouTubeTheater videoId>`; `youtubeWatchHref(id)` → `/?v=<id>`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/youtube-watch-href.test.ts
import { describe, expect, it } from 'vitest';
import { youtubeWatchHref } from '@/modules/youtube/utils/youtubeFormat';

describe('youtubeWatchHref', () => {
  it('points at the in-place home player, not the watch route', () => {
    expect(youtubeWatchHref('aqz-KE-bpKQ')).toBe('/?v=aqz-KE-bpKQ');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/youtube-watch-href.test.ts`
Expected: FAIL — got `/youtube/watch/aqz-KE-bpKQ`.

- [ ] **Step 3: Change `youtubeWatchHref`**

```ts
export function youtubeWatchHref(videoId: string): string {
  return `/?v=${encodeURIComponent(videoId)}`;
}
```

- [ ] **Step 4: Create `youtube-theater.tsx`**

Move lines 43–277 of the old watch page into a component that takes `videoId` instead of `useParams`. Keep:
- the video metadata query (`/api/youtube/video/[id]`), related query (`/api/youtube/search?q=`), bookmark state, `recordYouTubeWatch` effect;
- the `embeddable === false` → "Open in YouTube" card (Review Focus);
- the `madeForKids` notice;
- title/meta/description card and the `YouTubeVideoRow` related list (rows now select in place via Task 8).
Replace the plain `<iframe src={embedUrl}>` with **nothing** — the coordinator owns the player surface. Instead, on mount and whenever `videoId` changes:

```ts
React.useEffect(() => {
  if (!video) return;
  if (video.embeddable === false) return;
  void playerCoordinator.selectSource({
    kind: 'youtube-embed', id: video.videoId, videoId: video.videoId,
    title: video.title, thumbnailUrl: video.thumbnailUrl,
    channelTitle: video.channelTitle, madeForKids: video.madeForKids,
  });
}, [video]);
```

The theater renders a spacer that reserves the player's height so the layout does not jump before `PlayerHost` paints:
`<div className="aspect-video w-full rounded-[12px] bg-black" aria-hidden="true" />`.

Also render an autoplay-blocked Play button (the `PlayerHost` banner already does it; do not duplicate).

- [ ] **Step 5: Render it from `/`**

```tsx
'use client';
import * as React from 'react';
import { useSearchParams } from 'next/navigation';
...
function HomeInner() {
  const searchParams = useSearchParams();
  const videoId = searchParams.get('v') ?? '';
  const valid = /^[a-zA-Z0-9_-]{4,64}$/.test(videoId);
  return (
    <div className="space-y-5">
      {valid && <YouTubeTheater videoId={videoId} />}
      <YouTubeDiscovery leading={<><ContinueWatchingShelf /><SavedYouTubeShelf /></>} />
    </div>
  );
}
export default function HomePage() {
  return <React.Suspense fallback={null}><HomeInner /></React.Suspense>;
}
```

- [ ] **Step 6: Make the watch route a redirect**

Replace `app/youtube/watch/[videoId]/page.tsx` with:

```tsx
import { redirect } from 'next/navigation';

export default async function YouTubeWatchRedirect({ params }: { params: Promise<{ videoId: string }> }) {
  const { videoId } = await params;
  redirect(`/?v=${encodeURIComponent(videoId)}`);
}
```

- [ ] **Step 7: Preserve `q` in discovery**

In `youtube-discovery.tsx`, `handleSubmit` and `onSelectVideo` already push `youtubeWatchHref(id)` which is now `/?v=...`. They must keep `q`:

```ts
const selectVideoId = (id: string) => {
  const next = new URLSearchParams(searchParams.toString());
  next.set('v', id);
  router.push(`/?${next.toString()}`);
};
```

Use `selectVideoId` in place of both `router.push(youtubeWatchHref(...))` calls and in `onSelectVideo`. For a bare 11-char id the same helper applies.

- [ ] **Step 8: Run tests + typecheck**

Run: `pnpm vitest run tests/youtube-watch-href.test.ts && pnpm typecheck`
Expected: PASS, no type errors.

- [ ] **Step 9: Commit**

```bash
git add components/shared/youtube/youtube-theater.tsx app/page.tsx "app/youtube/watch/[videoId]/page.tsx" components/shared/youtube/youtube-discovery.tsx modules/youtube/utils/youtubeFormat.ts tests/youtube-watch-href.test.ts
git commit -m "feat(youtube): in-place theater at /?v= with watch redirect"
```

---

### Task 8: Cards and rows select in place

**Files:**
- Modify: `components/shared/youtube/youtube-video-card.tsx:102-137`
- Modify: `components/shared/youtube/youtube-video-row.tsx:13-22`
- Test: `tests/player-youtube-adapter.test.ts` (mapping already covered) + manual

**Interfaces:**
- Consumes: `playerCoordinator.selectSource`, `YouTubeVideoItem`.
- Produces: a shared helper so card and row select identically.

- [ ] **Step 1: Add the selection helper**

In `modules/youtube/utils/youtubeFormat.ts` (keeps one place that knows the URL contract):

```ts
export function youtubePlayerHref(videoId: string, currentSearch?: string): string {
  const params = new URLSearchParams(currentSearch ?? '');
  params.set('v', videoId);
  return `/?${params.toString()}`;
}
```

`youtubeWatchHref` stays as the plain `/?v=<id>` for places without a search context.

- [ ] **Step 2: Card → button**

Replace both `<Link href={youtubeWatchHref(...)}>` wrappers (thumbnail and title) with `<button type="button" onClick={() => selectVideo(video)} className="... text-left">`. Replace the "Watch" `<Button asChild><Link>` with `<Button size="xs" onClick={() => selectVideo(video)}>`.

`selectVideo` uses `useSearchParams()` + `useRouter()`:

```ts
const params = useSearchParams();
const router = useRouter();
const selectVideo = (v: YouTubeVideoItem) => {
  router.push(youtubePlayerHref(v.videoId, params.toString()), { scroll: false });
  void playerCoordinator.selectSource({
    kind: 'youtube-embed', id: v.videoId, videoId: v.videoId,
    title: v.title, thumbnailUrl: v.thumbnailUrl,
    channelTitle: v.channelTitle, madeForKids: v.madeForKids,
  });
};
```

Push first, then select: `app/page.tsx` also selects on mount from `?v=`, so a double-select would attach twice. Guard `selectSource` cheaply in the coordinator: if `active?.source.id === source.id && active.source.kind === source.kind` → return without destroying. Add that guard in Task 2's implementation (step 3) and extend the coordinator test:

```ts
it('does not restart the same source twice', async () => {
  const c = createPlayerCoordinator();
  c.setHostElement({} as HTMLElement);
  c.registerAdapterFactory('audio', () => fakeAdapter('audio', log));
  const s = { kind: 'audio' as const, id: 'a1', track: {} as never };
  await c.selectSource(s);
  await c.selectSource(s);
  expect(log).toEqual(['audio:attach', 'audio:play']);
});
```

- [ ] **Step 3: Row → button**

Same change in `youtube-video-row.tsx`: `Link` → `button type="button"` with `onClick={() => selectVideo(video)}`, keeping the flex classes and `text-left`.

- [ ] **Step 4: Run tests + typecheck + lint**

Run: `pnpm vitest run tests/player-coordinator.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS, no errors.

- [ ] **Step 5: Commit**

```bash
git add components/shared/youtube/youtube-video-card.tsx components/shared/youtube/youtube-video-row.tsx modules/youtube/utils/youtubeFormat.ts modules/player/controller/playerCoordinator.ts tests/player-coordinator.test.ts
git commit -m "feat(youtube): cards and rows select the in-place player"
```

---

### Task 9: ADR-004 boundary decision

**Files:**
- Create: `docs/decisions/004-youtube-playback-boundary.md`
- Modify: `docs/decisions/003-youtube-client-side-listening.md` (add a "Superseded in part by 004" line at the top)

**Interfaces:** none (documentation).

- [ ] **Step 1: Write ADR-004**

Content: viewing uses the official visible YouTube IFrame player at `/?v=`; the app never extracts YouTube media for playback; Listen remains an explicit, user-initiated action that writes OPFS through the existing client-side path and is not part of the player; the generic downloader keeps blocking YouTube hosts; YouTube URLs never enter the audio queue. One page, decision + consequences + what supersedes 003.

- [ ] **Step 2: Mark 003**

Add at the top of `003-youtube-client-side-listening.md`: `> Superseded in part by [ADR-004](./004-youtube-playback-boundary.md). The player boundary changed; the Listen mechanism did not.`

- [ ] **Step 3: Commit**

```bash
git add docs/decisions
git commit -m "docs(adr): record the YouTube playback boundary in ADR-004"
```

---

### Task 10: Browser verification (DevTools, real app)

**Files:** none. Verification only.

- [ ] **Step 1: Verify in-place flow**

`pnpm dev:local`, open `http://localhost:5003/`. Click a card → player appears above the feed, URL becomes `/?v=...`, dock is hidden, no navigation to `/youtube/watch/*`. Click a related row in the theater → same player switches video (one iframe in the Elements tree, not two).

- [ ] **Step 2: Verify Back/Forward and `q`**

Go back → previous state restores. Search `?q=music`, then click a card → URL keeps `q` and adds `v`. Close the player → `v` gone, `q` survives.

- [ ] **Step 3: Verify engine exclusivity**

Play a library audio track while a video is open → the video stops playing (Network shows no new `googlevideo.com` range requests for it) and the dock returns.

- [ ] **Step 4: Verify audio-only HLS**

In the Network panel, filter `m3u8` and `m4s|ts`, then load `https://stream.mux.com/BV3YZtogl89mg9VcNBhhnHm02Y34zI1nlMuMQfAbl3dM.m3u8` through the HLS audio path. Expected: **one** master/variant playlist plus audio rendition playlists and audio segments only — no video rendition playlist and no video segment requests. Paste the request list into the verification report.

- [ ] **Step 5: Verify blocked autoplay path**

In DevTools, `chrome://settings/content/sound` → block sound for `localhost`, reload, click a card. Expected: a Play button is visible and the state is not "playing". Unblock afterwards.

- [ ] **Step 6: Run the full gate**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all pass. Record counts.

---

## Self-review notes

- **Spec coverage:** §2 types → T1; §3 coordinator → T2; §4 adapters → T3–T5; §5 shell → T6; §6 in-place → T7–T8; §7 P0 doc → T9; §8 acceptance → T10.
- **Deviation from the design doc:** `StandaloneVideoModal` keeps its own modal (chosen at design review); `htmlVideoAdapter` is therefore only reachable when something calls `selectSource({kind:'video'})`, which today nothing does. That is dead code until used — **acceptable only because the type is shared**; if the reviewer objects, delete `htmlVideoAdapter` and keep `video` as a type-only placeholder. Flag it in the commit.
- **Type consistency:** `selectSource`, `stopPlayback`, `togglePlayback`, `registerAdapterFactory`, `setHostElement`, `getActiveAdapter`, `snapshot`, `capabilityFor`, `isHlsSource`, `youtubePlayerHref`, `youtubeEmbedOrigin`, `mapPlayerState` are each defined once and used by name everywhere above.
- **Review Focus tests:** exclusivity → T2 test; blocked → T2 test; double-select → T8 test; deep-link/Back → T10 steps 1–2; non-embeddable → T7 code retains the branch (no unit test: it is a render branch of an API response).
