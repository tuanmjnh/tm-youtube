# Design — Unified Player Shell + Playback Coordinator

**Date:** 2026-12-09
**Sources:** `docs/TM-Youtube-Player-Architecture-Review-v4.md`, `docs/TM-Youtube-Audio-Only-Streaming-Source-Guide-v1.md`, `docs/TM-Youtube-OpenTubeX-Client-First-Implementation-Spec-v1.md`
**Overrides (chốt với user):**
1. Engine = native `<audio>` / `<video>` + `hls.js`. No Video.js.
2. Listen = keep as-is (yt-dlp-wasm → OPFS → `audioPlaybackService`).
3. YouTube viewing = in-place at `/?v=<id>`; watch route only redirects.

## 1. What this is

One player shell at app root that renders the right engine for the current source, plus a coordinator that owns *what is selected*. Three source kinds today:

| Kind | Engine | Notes |
|---|---|---|
| `youtube-embed` | YouTube IFrame API (official, visible) | Autoplay only after a card click; stop on close |
| `audio` | native `<audio>`, `hls.js` for `.m3u8` | Wraps existing `audioPlaybackService`: queue, repeat, shuffle, sleep, Media Session, OPFS |
| `video` | native `<video>` + `hls.js` | Wraps `attachStandaloneVideoSource`; replaces the modal-only path |

Listen stays an explicit, separate action: it is not a `PlaybackSource`, it writes to OPFS and hands a `TrackRecord` to the audio engine. No YouTube URL ever enters the audio queue or the player state as `audio`.

## 2. Type model

`modules/player/domain/playbackSource.ts`

```ts
export type PlaybackSource =
  | { kind: 'youtube-embed'; id: string; videoId: string; title: string; thumbnailUrl?: string; channelTitle?: string }
  | { kind: 'audio'; id: string; track: TrackRecord }      // TrackRecord already carries url / opfsKey / mimeType
  | { kind: 'video'; id: string; target: StandaloneVideoTarget };

export type PlaybackStatus =
  | 'idle' | 'loading' | 'buffering' | 'playing' | 'paused' | 'ended' | 'blocked' | 'error';
```

`blocked` is added for autoplay rejection. `loading` covers metadata resolution; `buffering` is mid-stream stall. The existing `player-store.ts` status union gains `blocked` and keeps everything else so no caller breaks.

`modules/player/domain/playbackAdapter.ts`

```ts
export interface PlaybackAdapter {
  readonly kind: PlaybackSource['kind'];
  attach(host: HTMLElement, source: PlaybackSource): Promise<void>;
  play(): Promise<void>;      // rejects → coordinator sets 'blocked'
  pause(): void;
  stop(): void;               // pause + release element/iframe resources
  seek?(seconds: number): void;
  setVolume?(volume: number): void;
  setMuted?(muted: boolean): void;
  destroy(): void;
}
```

Adapters push state upward through a single callback:

```ts
type AdapterEvent =
  | { type: 'status'; status: PlaybackStatus }
  | { type: 'progress'; positionSeconds: number; durationSeconds: number }
  | { type: 'error'; message: string };
```

`MediaCapabilities` stays a plain object computed once per adapter, not a new type hierarchy: `{ seek, volume, mute, queue, repeat, shuffle, sleepTimer }`. YouTube advertises `seek/volume/mute` only; the transport bar hides the rest.

## 3. Coordinator

`modules/player/controller/playerCoordinator.ts` — module-level singleton, zustand-backed for React, same shape the app already uses.

Responsibilities:
- `select(source)` → destroy the previous adapter, create the new one, `attach` + `play`, write `sourceKind` into `usePlayerStore`.
- Exactly one live adapter at any time. Selecting audio while a YouTube embed is open destroys the embed (stops its playback).
- Owns `blocked` handling: on `play()` rejection, status = `blocked` and the surface shows a Play button.
- Never marks `playing` optimistically. Only the adapter's real `playing`/`PLAYING` event sets it.

`audioPlaybackService` keeps its public API. `directAudioAdapter` is a thin bridge: `attach()` mounts the shared `<audio>` element, `play()` calls `audioPlaybackService.resume()`, and the service's existing events feed `AdapterEvent`. Queue/repeat/shuffle/sleep/Media Session stay inside the service untouched.

## 4. Adapters

- `adapters/youtubeIframeAdapter.ts` — loads the IFrame API once (`https://www.youtube.com/iframe_api`), creates one player per selection, maps `onReady/onStateChange/onError/onAutoplayBlocked`. Uses `loadVideoById()` when only the video changes and the player already exists. Never sets `autoplay=1` in the URL; calls `playVideo()` after `onReady` following a user gesture. `enablejsapi=1`.
- `adapters/directAudioAdapter.ts` — bridge to `audioPlaybackService` (§3). Adds `hls.js` only for `hls-audio` tracks; `Hls` instance destroyed on `stop()`.
- `adapters/htmlVideoAdapter.ts` — bridge to `attachStandaloneVideoSource`; `Hls` instance destroyed on `stop()`.

`hls.js` stays a dynamic `import()` inside each adapter so it never enters the main bundle.

## 5. Shell and surface

`components/player/unified-player.tsx` mounted once in `app-shell.tsx` above `<main>` (sibling of `GlobalAudioPlayer`), so route changes do not remount it.

- `player-surface.tsx` renders a host `<div ref>`; adapter attaches its element/iframe into it.
- YouTube host: a 16:9 box, `min-height: 200px`, full feed width on mobile, two-column theater on `lg` (player + related list below/beside). Never shrinks into the audio dock.
- Audio keeps the existing compact dock (`global-audio-player.tsx`) but reads `sourceKind` to hide YouTube-irrelevant controls. When source is `youtube-embed` or `video` the dock is hidden — the theater surface is the player.

## 6. In-place viewing at `/`

`app/page.tsx`:
- reads `?v=`, and `?q=` remains the search query.
- If `?v=` present, renders `<YouTubeTheater videoId>` above `<YouTubeDiscovery>`; theater keeps the feed visible below.
- `YouTubeVideoCard` / `YouTubeVideoRow`: `Link` → `button`. Click calls `selectYouTube(video)`, which sets store + `router.push('/?v=<id>', { scroll: false })` (preserving `?q=`).
- Related-item click in the theater calls `select()` on the existing embed (no navigation).
- Close button: `stop()` the adapter, remove `?v=`, leave `?q=`.
- Back/Forward: a single `useEffect` syncs the adapter to `?v=`; unmount → stop.
- `youtubeWatchHref()` returns `/?v=<id>` everywhere; `app/youtube/watch/[videoId]/page.tsx` becomes a server redirect to `/?v=<id>` (deep-link compatibility).

Layout port: the theater's title/channel/description/related list moves from the old watch page into `components/youtube/youtube-theater.tsx`.

## 7. P0 → P2 task list

**P0 — boundary (already partly done, verify only)**
- ADR-004 records the chosen boundary: official visible embed for viewing, Listen as an explicit separate action, no YouTube URL in the generic downloader, no YouTube stream in the audio queue/OPFS music library except the explicit Listen action. Supersedes ADR-003's claim that listening is the normal flow.
- Confirm downloader policy still blocks YouTube hosts (existing test).

**P1 — foundation**
1. `player-store.ts`: add `sourceKind`, `currentSource`, `capabilities`, `blocked` status. Keep existing fields.
2. `modules/player/domain/*` types + adapter interface.
3. `playerCoordinator.ts` singleton.
4. `directAudioAdapter` over `audioPlaybackService`; fix the service's `play` handler to not set `playing` before the real `playing` event.
5. `htmlVideoAdapter` over `attachStandaloneVideoSource`; `StandaloneVideoModal` keeps working (it can call the coordinator or stay local — pick whichever is a smaller diff; do not duplicate state).
6. `youtubeIframeAdapter`.
7. `UnifiedPlayer` + `PlayerSurface` mounted in app shell.

**P1 — in-place**
8. `youtubeWatchHref` → `/?v=`.
9. Cards/rows → coordinator select.
10. `youtube-theater.tsx` ported from watch page; `/` renders it from `?v=`.
11. Watch route → redirect.
12. `youtube-discovery` preserves `q` when adding/removing `v`.

**P2 — UX**
13. Autoplay only from click; `blocked` shows Play; skeleton while the IFrame initializes.
14. Mobile theater sizing check (≥200 px, 16:9).
15. "Open in YouTube Music" stays as the concise song action next to Listen.
16. Unit tests: coordinator single-adapter invariant, `youtubeWatchHref`, status mapping, policy guard unchanged.

## 8. Acceptance criteria

- Card click shows the player on `/` and updates `?v=`; no navigation to `/youtube/watch/[id]`.
- Back/Forward and deep links restore the selected video; close removes `?v=` and stops playback.
- Selecting audio while YouTube is open stops the YouTube embed; selecting YouTube stops audio.
- Autoplay blocked → visible Play button, status stays `blocked`/`paused`, never `playing`.
- Home load without `?v=` starts nothing.
- HLS audio network trace shows only audio segments/playlists (verified in DevTools against `stream.mux.com/BV3YZtogl89mg9VcNBhhnHm02Y34zI1nlMuMQfAbl3dM.m3u8`).
- `pnpm typecheck`, `pnpm lint`, `pnpm test` pass. `pnpm build` on Linux CI; local Windows build only needs `✓ Compiled successfully`.

## 9. Files

New: `modules/player/{domain,controller,adapters}/*`, `components/player/*`, `components/youtube/youtube-theater.tsx`, `docs/decisions/004-youtube-playback-boundary.md`, tests.
Changed: `app/page.tsx`, `app/youtube/watch/[videoId]/page.tsx`, `components/app-shell/app-shell.tsx`, `components/shared/youtube/{youtube-video-card,youtube-video-row,youtube-discovery}.tsx`, `modules/youtube/utils/youtubeFormat.ts`, `stores/player-store.ts`, `modules/music/playback/audioPlaybackService.ts` (status event only), `components/media/global-audio-player.tsx`.

## 10. Not doing

- No Playwright (user chose DevTools verification).
- No media proxy; media bytes stay origin → browser.
- No YouTube extraction for playback; Listen is the only extraction path and it is not part of the player.
- No Video.js, no new dependency.
