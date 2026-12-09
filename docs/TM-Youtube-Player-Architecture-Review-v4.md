# TM-Youtube — Player, Audio Loading & In-Place Viewing Review v4

> Review date: 2026-12-09  
> Repository: https://github.com/tuanmjnh/tm-youtube  
> Branch: `main`  
> Reviewed HEAD: `4213802f7584719564c4c4fac9b5309ac02004b5`  
> Scope: latest Listen implementation, audio startup, unified player feasibility, autoplay, and simpler in-place YouTube viewing.

---

## 1. Executive summary

The latest changes move the product closer to the intended experience:

- `/` is now the YouTube discovery feed.
- Search state is URL-driven (`/?q=`).
- Continue Watching and Saved YouTube shelves are present.
- `/youtube` and `/music` were removed.
- Video cards gained a **Listen** action.
- The generic downloader blocks YouTube again, while the Listen path is deliberately separate.

However, the requested experience is not complete yet:

1. **Listen is not live audio streaming.** It extracts an audio-only representation, downloads the complete output into memory, writes it to OPFS, then starts the global audio player. Cold playback therefore has multiple serial startup steps.
2. **Watch still opens a separate page.** `YouTubeVideoCard` and `YouTubeVideoRow` still navigate to `/youtube/watch/[videoId]`.
3. **There is no unified player controller.** The app currently has a global HTML audio player, a separate HTML video modal for local/downloaded video, and a YouTube iframe on the watch route.
4. **The YouTube iframe is not wired to the IFrame Player API.** The current embed URL does not request autoplay or JavaScript API control.
5. **The Listen design has a material YouTube API policy conflict.** ADR 003 documents the risk but incorrectly treats the product being personal-use as a reason the published API policy does not apply. The policy document does not provide that personal-use exemption.

### Recommended direction

Build one **Unified Player experience and state model**, not one universal underlying media element:

- YouTube video: official YouTube IFrame Player API adapter.
- Independent/local/licensed audio and video: browser-native HTML media adapter (`<audio>` or `<video>`), with direct progressive playback where allowed.
- YouTube Music audio-only: open the official YouTube Music experience; do not route extracted YouTube audio into the custom player.

Open videos in an in-place player surface on Home (`/?v=<videoId>`), not a separate watch route. Attempt autoplay only after a deliberate user selection, and provide a tap-to-play fallback if the browser blocks it.

---

## 2. Repository snapshot and evidence

### 2.1 Latest commits reviewed

| Commit | Change | Assessment |
|---|---|---|
| `01b9ebc` | Root route becomes YouTube discovery; dashboard moved to `/workspace` | Correct product direction |
| `3f8e801` | Record watch history only after metadata resolves; Made-for-Kids exclusion | Good safety improvement |
| `4d63bee` | Map `madeForKids`; use privacy-enhanced embed; enforce narrow-screen player minimum | Good embed handling |
| `74caf67` | Close legacy YouTube downloader-policy paths | Good separation of downloader queue and YouTube viewing |
| `a325c9a` | Add client-side Listen; remove `/youtube` and `/music` routes | Adds Listen, but it is extraction + full-file download, not live streaming |
| `f12889f` | Add ADR 003 for client-side listening | Records the product decision, but its personal-use policy assumption should be revisited |
| `d09451f` | Prefer MP4/AAC audio format for Safari playback | Compatibility improvement; does not remove the cold-start cost |
| `4213802` | Remove stale podcast strings | Current HEAD at review time |

### 2.2 CI

The latest GitHub Actions run for HEAD completed successfully for:

- vendor runtime verification;
- TypeScript typecheck;
- ESLint;
- unit tests;
- production build.

Cloudflare, Vercel and Netlify deployment jobs were skipped. This review is a source-code review plus CI inspection; it is **not** a hands-on playback test in Chrome Android, Safari iOS or a deployed production environment.

---

## 3. Current Listen implementation and why first playback is slow

### 3.1 Current call chain

`components/shared/youtube/youtube-video-card.tsx`

- `handleListen()` calls `listenToYouTubeVideo(video, onStage)`.
- The UI reports broad stages (`extract`, `download`) through toasts.

`modules/youtube/services/youtubeLibraryService.ts`

The cold path is effectively:

1. Check IndexedDB for `trk_yt_<videoId>` and check whether the OPFS file exists.
2. Require browser Worker + WebAssembly JSPI support.
3. Initialize the browser yt-dlp/Pyodide runtime if it is not already initialized.
4. Extract metadata and available formats.
5. Select an audio-only format.
6. Download the entire output via `downloadInBrowser()`.
7. Receive the completed file as one `Uint8Array`.
8. Write all bytes to OPFS and close the file.
9. Create a `TrackRecord` and call `audioPlaybackService.playTrack()`.

The result is therefore not a progressive YouTube audio stream. Playback starts only after extraction, complete download and OPFS write have finished.

### 3.2 Main bottlenecks visible in source

| Bottleneck | Evidence | Effect |
|---|---|---|
| Large cold runtime | `ytDlpClient.ts` documents a ~43 MB engine download | First Listen pays a large initialization cost before the track can play |
| Worker/Pyodide initialization | `getHandle()` dynamically imports browser runtime and calls `createYtDlp()` | Adds startup and CPU/memory work on mobile |
| Serial extraction then transfer | `extractMediaInBrowser()` completes before `downloadInBrowser()` starts | No audio begins while metadata is being resolved |
| Whole-file buffer | `downloadInBrowser()` returns `Uint8Array`; caller receives `[file]` | Peak memory includes the entire output buffer |
| Write-before-play | `listenToYouTubeVideo()` writes and closes OPFS before `playTrack()` | No early playback from the first bytes |
| No detailed progress callback | `listenToYouTubeVideo()` calls `downloadInBrowser(videoUrl, bestAudio.id)` without its optional progress callback | UI can show stages, not accurate byte/speed progress |

A later Listen for a cached item is faster because `readOpfsFile()` returns the existing OPFS `File` and `AudioPlaybackService` creates an object URL. That cache helps repeat playback, but it does not make the first play live-streaming.

### 3.3 Policy boundary

The current ADR 003 explicitly says Listen extracts audio-only content from YouTube, stores it in OPFS and plays it with the global audio player. This conflicts with the published YouTube API Services Developer Policies for API Clients, which prohibit downloading/caching/storing YouTube audiovisual copies, separating audio/video components, promoting audio separately, and using a background player that is not displayed in the current page/tab/screen.

The policies apply to applications that use YouTube API Services. The published policy does not state that a private or personal-use API client is exempt. The policy guide also warns that violations can result in quota reduction, API key revocation or other action.

**Implementation consequence:** do not optimize the YouTube extraction path into lower-latency audio streaming or a custom background player. Replace the in-app YouTube Listen path with an official YouTube Music handoff. The app's own player should continue to support user-owned, licensed, publisher-provided and otherwise permitted independent audio sources.

References:

- https://developers.google.com/youtube/terms/developer-policies
- https://developers.google.com/youtube/terms/developer-policies-guide
- https://support.google.com/youtubemusic/answer/9266556?hl=en

---

## 4. Can one player handle audio and video?

### 4.1 Yes at the experience/controller level — not as one universal media engine

The product can have one player surface, one current-item model, one queue concept where applicable, and one consistent control layout. The actual engines must remain provider-specific:

| Playback kind | Engine | Notes |
|---|---|---|
| YouTube video | YouTube IFrame Player API | Must preserve YouTube's visible player and standard controls/features |
| Local / user-owned audio | `HTMLAudioElement` or native media adapter | Can use the app's own player UI and Media Session |
| Permitted direct audio URL | Browser media element | Prefer direct progressive playback with HTTP Range support on the source server |
| Local / permitted direct video | `HTMLVideoElement` + existing HLS adapter when appropriate | Can reuse the same shared transport/control state model |
| YouTube Music audio-only | Official YouTube Music app/site | TM-Youtube should open the official experience instead of extracting the audio component |

A YouTube iframe is cross-origin and is not an `HTMLAudioElement` or `HTMLVideoElement`. A single native media tag cannot replace it. The correct design is a single React player shell that selects an appropriate adapter for the active source.

### 4.2 Proposed type model

Use a discriminated union so provider boundaries are explicit:

```ts
export type PlaybackSource =
  | {
      kind: 'youtube-embed';
      videoId: string;
      title: string;
      channelTitle: string;
      thumbnailUrl?: string;
      madeForKids?: boolean;
    }
  | {
      kind: 'independent-audio';
      trackId: string;
      source: 'opfs' | 'local-file' | 'direct-url' | 'podcast';
    }
  | {
      kind: 'independent-video';
      mediaId: string;
      source: 'opfs' | 'local-file' | 'direct-url' | 'hls';
    };
```

Define a shared controller contract for the UI:

```ts
export interface PlaybackAdapter {
  load(source: PlaybackSource, options?: { autoplay?: boolean; startAtSeconds?: number }): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek?(seconds: number): void;
  getSnapshot(): PlaybackSnapshot;
  destroy(): void;
}
```

The concrete YouTube adapter should expose only operations supported by the IFrame Player API. Do not imply that YouTube supports the same audio-only, background or offline features as an independent audio file.

Recommended modules:

```text
modules/player/
  domain/
    playbackSource.ts
    playbackSnapshot.ts
    playbackAdapter.ts
  controller/
    playerCoordinator.ts
    playerStore.ts
  adapters/
    youtubeIframeAdapter.ts
    htmlAudioAdapter.ts
    htmlVideoAdapter.ts
  components/
    unified-player.tsx
    player-surface.tsx
    player-transport.tsx
    now-playing-panel.tsx
```

Migrate `audioPlaybackService` behind `htmlAudioAdapter` incrementally. Reuse `hlsVideoAdapter` behind `htmlVideoAdapter`; avoid keeping a second unrelated global state model for the video modal.

---

## 5. Remove the separate Watch page from the normal flow

### 5.1 Current issue

`YouTubeVideoCard` and `YouTubeVideoRow` still create links with `youtubeWatchHref(videoId)`, and `youtubeWatchHref()` still returns `/youtube/watch/[videoId]`. The `/youtube` discovery route was removed, but the watch route remains and is still the normal click path.

### 5.2 Proposed in-place flow

1. Keep the Home feed at `/` and search at `/?q=...`.
2. Add selected player state to the root-level player coordinator.
3. When a user chooses a video card, select `{ kind: 'youtube-embed', videoId, ...metadata }` and update the URL to `/?v=<videoId>` with shallow client-side navigation/state sync.
4. Render a visible player panel at the top of the Home feed (theater layout) and keep the feed/search results below it.
5. Selecting a related result calls `loadVideoById()` on the already-created player instead of navigating to another page.
6. Browser Back clears or restores the selected video from the URL.
7. Closing the player pauses/stops playback and removes the active YouTube player surface. Do not keep YouTube audio playing invisibly after the player is closed or hidden.
8. Retain `/youtube/watch/[videoId]` only as a compatibility/deep-link route that redirects to `/?v=<videoId>`; do not use it from regular cards.

### 5.3 Mobile and desktop layout

- Desktop: a two-column theater area (player + related list) may be used when width allows, but retain the standard YouTube player viewport and controls.
- Mobile: place the player first, with the feed below it; do not shrink an active YouTube player into a tiny bottom mini-player.
- YouTube embed viewport must be at least 200 × 200 px. Google's recommendation for a 16:9 player is at least 480 × 270 px. In narrow mobile layouts, preserve the 200 px minimum height/width and test the actual rendered box.
- Local audio can still use a compact dock/mini-player. This should be visibly differentiated from an active YouTube video player.

---

## 6. Autoplay behavior

### 6.1 Recommended behavior

- **Do not autoplay when Home first loads.** This prevents unexpected audio/video and avoids sending playback-related data on page load without a selection.
- **Attempt autoplay after an explicit user selection.** A tap/click on a video card should select and load that video into the already-mounted YouTube player.
- Use the YouTube IFrame Player API rather than a static iframe if in-app transport state and selection changes are required.
- Handle `onReady`, `onStateChange`, `onError`, and `onAutoplayBlocked`.
- If autoplay is blocked, show a clear Play button in the player surface. Never mark the item as playing until the player reports the PLAYING state.

The current `youtubeEmbedUrl()` builds `rel=0&modestbranding=1`; the watch page renders a plain iframe and does not set `autoplay=1` or `enablejsapi=1`. That explains why current Watch does not implement the requested autoplay/controller behavior.

### 6.2 Important browser limitation

Autoplay is not guaranteed. The YouTube IFrame API documents `onAutoplayBlocked`; browsers may block unmuted autoplay or scripted playback without a qualifying user interaction. A user gesture on the card is the right trigger, but an asynchronous API/player initialization may still mean playback is blocked. The UI must provide a one-tap fallback.

Do not use muted autoplay as a workaround to force playback. Do not autoplay a video on initial app load.

References:

- https://developers.google.com/youtube/iframe_api_reference
- https://developers.google.com/youtube/player_parameters

---

## 7. Faster playback for permitted audio/video sources

The following are suitable optimizations for the app's independent media library and user-authorized sources:

1. **Progressive playback:** use a direct media URL as the `<audio>`/`<video>` source when the source owner permits it; do not fetch the entire file into a JavaScript buffer before starting playback.
2. **HTTP Range:** support `Accept-Ranges: bytes`, correct `206 Partial Content`, `Content-Range`, and `Content-Length` responses on the app's own origin/source server. Verify that the storage/CDN provider honors range requests.
3. **Avoid whole-file buffering:** for OPFS imports, write with `File.stream().pipeTo(writable)` where possible; for playback, create a `File` object URL rather than `arrayBuffer()`-loading the file.
4. **Preload appropriately:** use `preload="metadata"` for lists and inactive tracks; start loading the selected direct source immediately after a user action. Do not preload many full audio/video assets from a feed.
5. **HLS:** keep HLS for permitted adaptive video/audio sources where it is actually provided by the source; use native HLS on Safari and hls.js where required.
6. **Use a warm player instance:** keep the HTML audio/video element and its event handlers mounted in the root player provider so route transitions do not reinitialize playback.
7. **Track real readiness:** distinguish `idle`, `loading-metadata`, `buffering`, `playing`, `paused`, `ended`, `blocked` and `error` instead of showing a generic loading spinner for every stage.
8. **Measure:** capture user-action-to-`playing` latency, first-frame latency, rebuffer count, bytes received before start and cache-hit ratio. Do not optimize based only on download completion time.

For YouTube itself, optimize the official embed path: load the IFrame API once, initialize the player surface on demand, use a warm player to load the selected video, preserve the embed's visible/standard UI, and handle autoplay blocking. Use YouTube Music's official Audio-only mode for music listening without loading video; official audio-only for music and background playback are YouTube Music Premium benefits, while podcast audio-only is available without Premium for eligible content.

---

## 8. Concrete implementation tasks

### P0 — Correct product boundary

- [ ] Revisit `docs/decisions/003-youtube-client-side-listening.md`.
- [ ] Do not treat “personal use” as a documented exception to YouTube API policies.
- [ ] Remove the YouTube audio extraction/OPFS playback path from the API-client product flow.
- [ ] Replace the Listen action with an explicit **Open in YouTube Music** action using the canonical `music.youtube.com/watch?v=<id>` URL.
- [ ] Keep `yt-dlp-wasm` only for independent providers/content that the user is authorized to download and whose source policies permit extraction.
- [ ] Keep YouTube blocked from generic downloader paths, including resume/retry of legacy jobs.

### P1 — Unified player foundation

- [ ] Introduce `PlaybackSource`, `PlaybackSnapshot`, `PlaybackAdapter` and a single `PlayerCoordinator`.
- [ ] Move current `audioPlaybackService` functionality behind `htmlAudioAdapter` without regressing OPFS playback, queue, Media Session, repeat, shuffle or sleep timer.
- [ ] Wrap `hlsVideoAdapter`/`StandaloneVideoModal` as the independent-video adapter.
- [ ] Add `youtubeIframeAdapter` for official YouTube embeds, with `onReady`, state changes, errors and autoplay-blocked handling.
- [ ] Mount one `UnifiedPlayer` host at root/app-shell level. It may switch renderers, but it must not mount competing active audio/video engines.
- [ ] Keep YouTube visible while playing; stop/pause it when its player surface is closed or removed.

### P1 — In-place YouTube viewing

- [ ] Change card/row selection from Link navigation to `playerCoordinator.selectYouTube(video)`.
- [ ] Keep selected video in `/?v=<videoId>`; preserve `/?q=` search state.
- [ ] Render a visible theater player above the home feed.
- [ ] Use `loadVideoById()` for selection changes on the existing player.
- [ ] Keep a compatibility redirect from `/youtube/watch/[videoId]` to `/?v=<videoId>`.
- [ ] Update Back/Forward behavior and deep-link loading.
- [ ] Retain official YouTube title, thumbnail and player controls; custom controls must not conflict with or obscure the player UI.

### P2 — Autoplay and UX

- [ ] Attempt autoplay only from an explicit selected-video user action.
- [ ] On `onAutoplayBlocked`, show an obvious Play action and accurate paused state.
- [ ] Do not autoplay on initial Home load.
- [ ] Add loading skeleton for player initialization and first frame.
- [ ] On mobile, use a theater view with at least the required minimum viewport; don't convert YouTube playback into a tiny hidden/mini player.
- [ ] Use a concise, direct Open in YouTube Music action for songs.

### P2 — Quality and test coverage

- [ ] Add Playwright tests for Home-to-player selection without route change, URL state, Back/Forward, switching between videos, and closing/pausing.
- [ ] Add tests for local audio, local video and HLS adapters sharing the same player state model.
- [ ] Test Chrome Android, Safari iOS and desktop Chrome/Firefox/Safari; autoplay behavior must be tested as allowed/blocked, not asserted always successful.
- [ ] Assert no YouTube stream enters the custom audio queue or OPFS music library.
- [ ] Add performance measurements for tap-to-first-frame and tap-to-audio-playing on independent sources.

---

## 9. Acceptance criteria

The upgrade is complete when:

- [ ] Selecting a YouTube card opens the player in the existing Home surface; regular viewing does not navigate to `/youtube/watch/[id]`.
- [ ] The same player shell can play YouTube embeds, independent audio and independent video through the correct adapter.
- [ ] The app does not claim one native media element handles YouTube iframe playback.
- [ ] A click/tap on a video attempts playback immediately; if the browser blocks it, a visible Play action is shown and state remains paused.
- [ ] Home never starts a video automatically without a user selection.
- [ ] YouTube playback always uses the official visible YouTube player, including its controls and ads.
- [ ] Closing/removing the YouTube player stops its playback; no YouTube background audio remains.
- [ ] Local/licensed/direct audio starts progressively where the source supports it; the app does not wait to buffer the entire media file first.
- [ ] Replaying an OPFS local file starts without a full JavaScript memory copy.
- [ ] Unit tests, typecheck, lint, production build and Playwright browser tests pass.

---

## 10. Source files to change

| File | Proposed change |
|---|---|
| `components/shared/youtube/youtube-video-card.tsx` | Replace Watch route navigation with in-place player selection; replace Listen extraction with Open in YouTube Music |
| `components/shared/youtube/youtube-video-row.tsx` | Same in-place selection behavior |
| `components/shared/youtube/youtube-discovery.tsx` | Add player selection URL state (`v`) while preserving search query (`q`) |
| `app/youtube/watch/[videoId]/page.tsx` | Compatibility redirect or remove after migration |
| `modules/youtube/services/youtubeLibraryService.ts` | Remove YouTube media extraction/OPFS track creation from API-client flow; retain bookmark/history functions |
| `modules/music/playback/audioPlaybackService.ts` | Migrate under `htmlAudioAdapter` while preserving existing local audio capabilities |
| `modules/video/playback/hlsVideoAdapter.ts` | Reuse through `htmlVideoAdapter` |
| `modules/player/*` | Add shared player domain/controller/adapters/components |
| `components/app-shell/app-shell.tsx` | Mount one persistent Unified Player host |
| `docs/decisions/003-youtube-client-side-listening.md` | Supersede with policy-compliant decision and migration notes |
| `tests/*` | Add player state, route, autoplay-block, adapter and browser interaction tests |

---

## 11. Official references

- YouTube API Services Developer Policies: https://developers.google.com/youtube/terms/developer-policies
- Developer policy guide (custom play button, player behavior, possible consequences): https://developers.google.com/youtube/terms/developer-policies-guide
- YouTube IFrame Player API Reference: https://developers.google.com/youtube/iframe_api_reference
- Embedded player parameters, autoplay and minimum size: https://developers.google.com/youtube/player_parameters
- YouTube Music Premium / Audio-only / Background play: https://support.google.com/youtubemusic/answer/9266556?hl=en

