# TM-Youtube — Mobile Background Audio & Media Session PWA Implementation Spec

**Version:** 1.0  
**Date:** 2026-12-11  
**Target repository:** `https://github.com/tuanmjnh/tm-youtube`  
**Repository snapshot reviewed:** `main` — commit `5ef7afac00ba2c2f73fe020400633ec71ef6cc83`  
**Implementation priority:** Android Chrome / Android installed PWA first; iOS Safari / Home Screen PWA best-effort.

---

## 0. Instructions to the AI coding agent

Read this document together with the complete current repository before modifying code. The repository may have advanced beyond the snapshot listed above.

The goal is to improve the existing player so a user can:

1. Start a supported audio-only Listen session while TM-Youtube is visible.
2. Switch to another Android app without audio stopping.
3. Lock the phone / turn off the screen while audio continues.
4. Control playback from Android's lock screen, notification/media controls, Bluetooth headset and supported hardware media keys.
5. Continue to use the same player UI, queue, seek bar, playback state and local persistence when returning to TM-Youtube.

**Do not build a second player.** Extend the current player ownership and audio service. Preserve the existing player UI, current Listen workflow, queue behavior, source-switch rules, local-first architecture, downloader policy and official YouTube IFrame Watch path.

Do not claim that a PWA can guarantee background execution on every browser/device. Implement the browser-supported path, detect capabilities, give a useful fallback, and document platform-specific limitations.

### Non-goals

- Do not move playback into a Service Worker. A Service Worker is not a persistent audio playback process.
- Do not use silent audio loops, fake notifications, hidden video tricks, Wake Lock hacks, or periodic timers to defeat OS/browser suspension.
- Do not promise uninterrupted playback after the OS force-stops the browser, kills the app, reboots the device, or the network drops.
- Do not turn the official YouTube IFrame Watch player into a hidden audio extractor.
- Do not change the YouTube Download policy or add a downloader bypass.
- Do not add MongoDB, server-side user records, cloud player state, or a second remote playback service.
- Do not require Google login for background playback.
- Do not put cookies, OAuth access tokens, or refresh tokens in the playback engine.

---

## 1. Existing implementation review

The following findings were verified in the repository snapshot at the commit above. Re-check them against HEAD before coding.

### 1.1 Existing files and responsibilities

| File | Existing responsibility | Required action |
|---|---|---|
| `modules/music/playback/audioPlaybackService.ts` | Long-lived singleton service; creates one `new Audio()` in `init()`; handles direct audio, persistence, history, queue, progress and Media Session | Keep as the central owner for audio playback; harden it and extend HLS handling |
| `modules/player/adapters/directAudioAdapter.ts` | Coordinator adapter; delegates ordinary audio operations to `audioPlaybackService` | Keep it as a thin adapter; avoid creating a second audio output |
| `modules/player/adapters/hlsAudioAdapter.ts` | Creates a separate hidden `<audio>` element and attaches hls.js | Refactor so hls.js attaches to the central service's one audio element, or remove this duplicate element path |
| `modules/player/controller/playerCoordinator.ts` | Owns active source/adapter, generation guards, source transitions and visual Media Session handling | Keep as the single playback authority; coordinate audio session metadata/actions without duplicate handlers |
| `modules/player/adapters/htmlVideoAdapter.ts` | Creates the visible local/HLS video element | Preserve for video playback; it is not the background audio engine |
| `modules/player/adapters/youtubeIframeAdapter.ts` | Official YouTube IFrame Player for Watch | Preserve official visible Watch behavior; don't use it as a covert background audio engine |
| `modules/player/player-host.tsx` | Mounts the coordinator host and registers adapters once | Keep mounted in the persistent app shell; verify route changes do not unmount the audio service |
| `components/providers/app-providers.tsx` | Calls `audioPlaybackService.init()` from root providers | Preserve root-lifetime initialization; make initialization idempotent and safe in React Strict Mode |
| `components/media/global-audio-player.tsx` | Existing unified player dock, controls, queue and seek UI | Reuse it; do not add a second background player component |
| `modules/youtube/services/youtubeLibraryService.ts` | `listenToYouTubeVideo()` uses yt-dlp-wasm to resolve an audio-only URL, creates an audio TrackRecord and calls `playerCoordinator.selectTrack()` | Preserve existing Listen path; make its async autoplay behavior robust and user-gesture compliant |
| `public/sw.js` | App shell/runtime asset caching | Do not add playback responsibilities to it |

### 1.2 What already exists

`AudioPlaybackService` currently:

- Owns a persistent singleton `HTMLAudioElement` created with `new Audio()`.
- Is initialized from root `AppProviders` and is intended to survive Next.js route transitions.
- Updates Zustand player status and progress from native audio events.
- Persists playback position/state locally using the existing Dexie database.
- Registers `navigator.mediaSession` metadata (`title`, `artist`, `album`, `artwork`).
- Registers `play`, `pause`, `stop`, `previoustrack`, `nexttrack`, `seekbackward`, `seekforward`, and `seekto` handlers.
- Updates Media Session playback state and position state.
- Persists progress during playback and on `pagehide`.

Therefore **do not rewrite Media Session from scratch**. Audit, consolidate and complete the existing implementation.

### 1.3 Confirmed gaps / risks

1. `hlsAudioAdapter.ts` currently constructs another hidden audio element. Its Media Session integration is not as complete as the direct singleton service. This creates two possible audio output paths and two lifecycle owners.
2. `directAudioAdapter` delegates regular audio to the singleton service but the HLS branch owns a separate engine. The target design must make direct and HLS audio use the same persistent output element.
3. `AudioPlaybackService.registerMediaSession()` currently registers both `play` and `pause` through a toggle function. Media Session action callbacks should be explicit: a `play` action must always play, and a `pause` action must always pause. Toggling can invert the intended state if duplicate or delayed controls arrive.
4. `playerCoordinator.syncVisualMediaSession()` deliberately returns for `source.kind === 'audio'`, because the audio service owns its session. This split is acceptable only when every audio format, including HLS, is handled by the same audio service.
5. `listenToYouTubeVideo()` performs an asynchronous extraction before it has a playable stream URL, then calls `selectTrack({ autoplay: true })`. A mobile browser may no longer consider the original tap a fresh user activation by the time extraction finishes. A `NotAllowedError` or blocked status must be handled as a normal fallback with a visible Play action.
6. `pagehide` is used for persistence. It must not trigger audio teardown or an unconditional pause. The service must remain alive while the browser is backgrounded whenever the browser/platform permits it.
7. YouTube IFrame Watch is a distinct source type. Background audio acceptance criteria in this document apply primarily to the app's audio-only Listen output path, not to extracting audio from a hidden IFrame.

---

## 2. Product behavior and scope

### 2.1 Primary supported experience

The primary flow is:

1. User opens TM-Youtube in Android Chrome or installs the PWA.
2. User explicitly taps **Listen** on a supported video.
3. TM-Youtube resolves an audio-only stream using the existing Listen pipeline.
4. The resolved stream is assigned to the central audio engine and playback begins if the browser allows it.
5. While playing, Android can surface the media notification / lock-screen controls through Media Session.
6. User switches to Maps, Messenger, browser, home screen, or locks the phone. Playback continues while Chrome/PWA and the platform keep the media session alive.
7. User can play/pause/skip/seek via OS media controls where supported.
8. When the user returns to TM-Youtube, the same player state is shown without creating a second audio element or resuming a stale source.

### 2.2 Source scope

| Source | Background policy in this project |
|---|---|
| Direct audio (`direct-audio`) | Primary background path; use central persistent audio element |
| HLS audio (`hls-audio`) | Must be upgraded to use the same central audio element and Media Session owner |
| Local audio / OPFS audio | Should use the same central audio engine |
| Podcast / other supported audio records | Should use the same central audio engine |
| Local video (`video`) | Keep visible video element; do not silently convert into hidden background audio |
| Official YouTube Watch (`youtube-embed`) | Keep the official visible IFrame Player. Do not guarantee background audio from a hidden or detached IFrame |
| YouTube Listen result | Use the existing audio-only TrackRecord / coordinator path and apply the normal audio background behavior, subject to the source's validity and applicable platform rules |

### 2.3 Desired UX states

- `idle`: no active media session.
- `preparing`: Listen extraction is in progress; show progress and a cancel/stop option if the current workflow supports it.
- `ready-to-play`: extraction completed but browser blocked autoplay; show a prominent one-tap Play action.
- `loading` / `buffering`: source attached and waiting for media data.
- `playing`: audio element confirms playback; Media Session state is `playing`.
- `paused`: audio element is paused; Media Session state is `paused` while a resumable track remains selected.
- `ended`: track ended; run current queue/repeat rules; update Media Session accordingly.
- `error`: expose a meaningful error and retry action without launching another concurrent engine.

Do not label a track as `playing` simply because `audio.play()` was requested. Use the element's `playing` event / actual state as the source of truth.

---

## 3. Target architecture

### 3.1 One output element for all audio

Use the existing `audioPlaybackService` as the central audio engine and lifecycle owner.

Target topology:

```text
GlobalAudioPlayer (existing UI)
          |
          v
PlayerCoordinator (one active source / generation guard)
          |
          v
DirectAudioAdapter (thin coordinator adapter)
          |
          v
AudioPlaybackService (one persistent HTMLAudioElement)
          |                         |
          |                         +-- Media Session metadata/actions/state
          |
          +-- Direct URL source
          |
          +-- hls.js attached to the SAME audio element
          |
          +-- Local / OPFS object URL
```

Rules:

- At most one active audio output element per app document.
- HLS is a streaming controller attached to the shared audio element, not a second audio element.
- `PlayerCoordinator` remains the owner of active source selection, handoff and stale-operation generation.
- `AudioPlaybackService` remains the owner of the actual audio output element and audio-specific media events.
- Do not create an `Audio()` instance inside React components, hooks, adapters, or each queue item.
- Do not create a new `<audio>` tag for every source switch.
- Audio element must not be conditionally mounted inside a transient page/component. It must live for the root app session.

### 3.2 HLS integration

Refactor `hlsAudioAdapter.ts` / `AudioPlaybackService` so hls.js attaches to the service-owned audio element.

Required lifecycle API (exact naming is up to the agent):

- `getOrCreateAudioElement()` — returns the singleton element after initialization.
- `loadDirectSource(track, url, startPosition, autoplay)` — clears HLS state, sets source, loads and optionally plays.
- `loadHlsSource(track, url, startPosition, autoplay)` — destroys prior HLS controller, resets the shared audio element, creates Hls.js, attaches it to the shared element, loads manifest and optionally plays after ready.
- `releaseCurrentSource({ preserveTrackState })` — detach/destroy source controllers and revoke object URLs without creating a second player.
- `play()` / `pause()` / `stop()` / `seek()` / `setVolume()` / `setMuted()` — all operate on the shared element.

Use the current lazy HLS loader. Preserve existing `pickAudioRenditionUrl()` behavior where appropriate, but ensure the selected audio rendition is truly audio-only. Do not silently fall back to a muxed video rendition and then claim bandwidth-saving audio-only playback. If a manifest has no separate audio rendition, label/report the actual behavior accurately or reject that optimization path.

On source switch:

1. Increment/validate the current player generation through `PlayerCoordinator`.
2. Pause the shared audio element immediately.
3. Detach/destroy the previous HLS controller before assigning the next source.
4. Remove previous source and listeners only when owned by the service; do not remove the singleton element itself.
5. Revoke any previous OPFS object URL only after it is no longer in use.
6. Assign and prepare the new source.
7. Register/update Media Session metadata.
8. Attempt playback only when allowed by the current user interaction/autoplay policy.

HLS teardown must be idempotent. Avoid duplicate `ended`, `timeupdate`, `playing` or error listeners after multiple source changes.

### 3.3 Single Media Session owner for audio

For audio sources, `AudioPlaybackService` is the only writer to `navigator.mediaSession`.

For non-audio visual sources, retain the existing coordinator visual session behavior, but ensure the handoff clears/replaces the previous session cleanly.

Do not let both coordinator and service register competing audio action handlers.

### 3.4 Service Worker boundary

`public/sw.js` remains for app shell and runtime asset caching only.

- Do not attempt to keep an audio stream alive from a Service Worker.
- Do not intercept all media requests just to keep the page active.
- Do not cache live/expiring stream URLs as if they were stable offline media.
- Do not rely on periodic Background Sync to advance audio playback.
- Preserve existing Range request behavior; media streaming often uses byte ranges and should not be broken by broad caching.

---

## 4. Media Session implementation requirements

### 4.1 Capability detection

Use feature detection:

```ts
const supportsMediaSession =
  typeof navigator !== 'undefined' && 'mediaSession' in navigator;
```

Feature detection is not a guarantee that every action handler is supported. Each optional handler must be registered inside its own guarded operation or use a safe wrapper. Unsupported actions must not break the remaining metadata/playback integration.

Do not assume `MediaMetadata`, `setPositionState`, or every `setActionHandler` action is available merely because `navigator.mediaSession` exists.

### 4.2 Metadata

Update metadata whenever the active audio track changes:

- `title`: track title, with a safe fallback.
- `artist`: channel / artist / publisher.
- `album`: album / playlist / `TM-Youtube` fallback.
- `artwork`: use valid, absolute HTTPS artwork URLs where possible; provide the local PWA icon fallback.
- Avoid passing malformed data URLs or inaccessible remote images as the only artwork.

When switching from audio to a visual source or stopping playback, clear or replace metadata so an old track is not shown in the lock-screen notification.

### 4.3 Action handlers

Implement explicit handlers:

| Action | Required behavior |
|---|---|
| `play` | Call an explicit `play()` method; never toggle |
| `pause` | Call an explicit `pause()` method; never toggle |
| `stop` | Stop audio and update player + Media Session state; preserve or clear selected track according to current product behavior |
| `previoustrack` | Delegate to the existing queue service/coordinator |
| `nexttrack` | Delegate to the existing queue service/coordinator |
| `seekbackward` | Seek backward by `details.seekOffset ?? 10` seconds |
| `seekforward` | Seek forward by `details.seekOffset ?? 10` seconds |
| `seekto` | Seek to `details.seekTime` when finite; respect `fastSeek` only if available and intentionally supported |

Action handlers should delegate to the same player service/coordinator methods used by the visible UI. Do not duplicate queue logic in a Media Session callback.

When removing a handler, pass `null` where supported; handle exceptions for browser differences.

### 4.4 Playback state and position

- Set `mediaSession.playbackState = 'playing'` only after the media element enters `playing`.
- Set it to `paused` for an intentionally paused selected track.
- Set it to `none` when there is no active media session.
- Call `setPositionState({ duration, playbackRate, position })` only with finite, valid values.
- Update position when metadata/duration becomes available and as playback advances, but throttle calls to avoid excessive work.
- On seek, update both the actual element and the position state immediately.
- Clear position state or handle invalid duration safely when the source changes.

### 4.5 Explicit play/pause, never toggle from system commands

Current code routes both Media Session `play` and `pause` to `togglePlayPause()`. Change this.

Recommended API shape:

```ts
async function playFromMediaSession(): Promise<void> {
  if (!audio) return;
  if (!audio.paused) return;
  await audio.play();
}

function pauseFromMediaSession(): void {
  if (!audio || audio.paused) return;
  audio.pause();
}
```

These are illustrative only. Reuse the actual service's methods and generation guards; don't create duplicate public APIs unless needed.

---

## 5. Background lifecycle and Android behavior

### 5.1 Playback must begin from a user action

The user must deliberately tap Listen / Play while the app is visible.

`listenToYouTubeVideo()` does extraction asynchronously before a stream URL is known. Therefore:

- Preserve the synchronous tap handler and show a clear preparation state immediately.
- After extraction, attach the resolved source to the existing player.
- Attempt autoplay once.
- If the browser rejects playback with `NotAllowedError` / autoplay blocked, set `ready-to-play` or `blocked` and show a Play button. Do not loop/retry automatically.
- Keep the audio element and track metadata ready so the next explicit tap can start playback without re-extracting when the URL is still valid.
- Never claim that a delayed async call retains user activation on every browser.

### 5.2 Visibility and lifecycle events

The app must not pause audio merely because:

- `document.visibilityState` becomes `hidden`;
- the user changes tabs;
- the user returns to the Android launcher;
- the user turns off the display;
- Next.js changes routes while root providers remain mounted.

Use `visibilitychange`, `pagehide`, `pageshow`, and where supported `freeze` / `resume` only for state persistence, diagnostics and restoration decisions. Do not treat these events as a request to stop playback.

Rules:

- `pagehide`: persist the latest track/position/queue/settings. Do not destroy the audio element or call pause just because the event fired.
- `pageshow`: reconcile in-memory state with the real audio element; do not blindly call play and cause a duplicate session.
- `visibilitychange`: avoid expensive UI polling while hidden, but do not stop the media element.
- browser discard/reload: restore the last selected track and position as paused. Do not auto-resume after a full document restart unless the user explicitly presses Play; browser autoplay policy and user expectation take priority.
- React unmount of a page: must not dispose the root audio service.

### 5.3 OS interruptions and audio focus

The browser/OS owns audio focus for web media. The app should:

- Reflect actual `pause` / `playing` events from the element.
- Not auto-resume against an OS/user pause.
- Support pause/play through Media Session when the browser sends those actions.
- Avoid custom hacks to fight audio focus, calls, alarms, navigation prompts or another app taking exclusive focus.
- Preserve playback position after interruption.

### 5.4 Android Chrome / installed PWA

Target expected behavior on current Android Chrome:

- Media element playback can continue after the tab/PWA goes to background on supported builds.
- Media Session metadata/actions can be surfaced by Chrome to Android media controls.
- Lock-screen / notification presentation is browser and OS managed; the web app must not create a fake persistent notification.
- Playback still depends on browser version, device power management, OS memory pressure, user force-stop, network state, stream validity and battery policies.

Do not promise that every Android manufacturer ROM behaves identically. Add a short in-app troubleshooting hint where appropriate: keep Chrome/PWA updated, do not force-stop the app, and check battery/background restrictions when a device-specific ROM interrupts playback.

### 5.5 Android 17 / future native shell

Current Android developer documentation describes stricter background-audio lifecycle requirements for apps on Android 17, including visible activity or an eligible foreground service for background audio interactions. A PWA cannot declare its own Android foreground service or native Media3 service.

For this PWA phase:

- Test on Android 17 devices/betas or release builds available to QA.
- Treat Chrome's own media integration as browser-controlled behavior; do not claim the PWA has its own foreground service.
- If reliable native-level background execution is later required, create a separate Android app wrapper/companion using AndroidX Media3 `MediaSessionService` and a properly initiated media-playback foreground service. The native service must own the playback session or bridge it intentionally; do not run a native player and a WebView audio player simultaneously.

---

## 6. iOS Safari and iOS Home Screen PWA

Support iOS as best-effort web playback, but do not promise native-equivalent background reliability.

Requirements:

- Use a normal `HTMLAudioElement` as the output path, not Web Audio as the only playback source.
- Use Media Session where present, with graceful fallback when actions are missing or unreliable.
- Keep controls usable inside TM-Youtube after the user returns to the app.
- Show a clear blocked/resume state when Safari requires another tap.
- Test Safari tab mode and Home Screen installed PWA separately.
- Test lock screen, Control Center pause/resume, AirPods/headset controls, incoming call interruption, and track end/next behavior.
- Do not use a hidden iframe or silent loop to simulate background playback.

A native iOS app has a distinct implementation path: `AVAudioSession` configured for playback and the Background Modes audio capability. A web PWA cannot enable those Xcode capabilities. If native iOS support becomes a requirement, plan a separate native wrapper/player integration rather than trying to imitate it with JavaScript.

---

## 7. Stream reliability and Listen-specific handling

### 7.1 Preserve current Listen pipeline

Current `modules/youtube/services/youtubeLibraryService.ts` behavior:

1. Verify JSPI support.
2. Call `extractMediaInBrowser(videoUrl)`.
3. Choose the best audio format with `pickBestAudioFormat()`.
4. Determine direct audio vs HLS.
5. Construct a `TrackRecord` with audio metadata/source type.
6. Call `playerCoordinator.selectTrack(track, [track], { autoplay: true, origin: 'user-action' })`.

Do not replace this with a second extractor or a second player as part of the background task.

### 7.2 Stream URL lifetime

Resolved stream URLs may be temporary, signed, IP-bound, or otherwise expire. Treat them as runtime playback URLs, not permanent library URLs.

- Do not persist an expiring stream URL as a durable synced media asset.
- Keep only the minimal local resume metadata required by current app behavior.
- If an expired stream fails, show a recoverable error and offer **Refresh stream / Retry Listen** while online.
- Re-extract only for the currently selected item and guard the async result with the current player generation/request identity.
- Do not restart a different or stale track when a previous extraction completes late.
- Do not run repeated background extraction loops to keep a source alive.
- Do not silently fall back from an audio-only stream to a muxed video stream and call it audio-only.

### 7.3 Network and buffering

- Preserve byte-range support where the provider and browser support it.
- Do not set `preload="auto"` for all items in a queue. Use metadata / limited preloading to control mobile data use.
- Keep the active stream's network requests going while the browser permits media playback.
- Expose useful states for `waiting`, `stalled`, `suspend`, `canplay`, `playing` and `error` where they add diagnostic value.
- A stream error must not spawn another HTMLAudioElement.
- When the network returns, provide a user-visible Retry/Refresh action. Avoid aggressive infinite auto-retry.

---

## 8. Player state, queue and storage

### 8.1 Keep current local-first storage

Continue using existing Dexie / IndexedDB tables and existing playback state records. Do not add a server database or cloud sync requirement.

Persist only what is needed:

- current track identity and display metadata;
- current position (throttled during playback, immediately on pause/pagehide);
- queue IDs and queue index;
- repeat/shuffle and playback preferences if they are already persisted;
- last known duration where useful.

Do not persist:

- an active `HTMLAudioElement` object;
- object URLs;
- Media Session objects;
- live HLS controller instances;
- signed/temporary URLs as stable long-term playback resources unless current data model explicitly treats them as ephemeral and has expiry handling;
- Google cookies or OAuth tokens as part of playback state.

### 8.2 Restore behavior

- On a normal route transition, do nothing to the active audio output.
- On document reload / browser discard, restore UI metadata and last position as paused.
- If a local OPFS file no longer exists, surface a recoverable missing-file state.
- If a stream URL expired, refresh it only after a user action.
- Do not auto-start playback after a cold launch based only on saved state.

### 8.3 Queue actions from lock screen

Media Session `nexttrack` / `previoustrack` must use the existing queue service and coordinator selection path.

For YouTube Listen items, the next queue item may need a fresh extraction because the old direct URL may have expired. Implement a single in-flight extraction per current queue target and cancel/ignore stale results. Keep the queue's current ordering/repeat/shuffle semantics.

If previous/next is unavailable (no queue item), don't throw; keep the current session stable.

---

## 9. UI / settings requirements

Do not introduce a duplicate player surface. Reuse `GlobalAudioPlayer` and the existing player dock / full player.

Add only small, useful feedback where appropriate:

- A one-time mobile hint: “You can switch apps or lock your phone while audio is playing. Media controls appear when supported by your browser.”
- A capability line in Settings → Player / About: `Background audio: supported by this browser` / `Media controls: available` / `Limited`.
- A blocked autoplay state with an explicit Play button.
- A stream-expired state with a Refresh stream action.
- A concise troubleshooting hint when the page resumes and the media element is unexpectedly paused.

Avoid a fake “Background Service” toggle. The web app cannot force Android/iOS to keep the browser process alive.

### 9.1 Capability probe

Create a small read-only helper, for example `getBackgroundAudioCapabilities()`:

- `htmlAudio`: audio element support;
- `mediaSession`: `navigator.mediaSession` available;
- `mediaMetadata`: `MediaMetadata` available;
- `positionState`: `setPositionState` available;
- `actionHandlers`: per-action registration result;
- `standalone`: PWA display-mode status;
- `platform/browser`: coarse platform classification only, without fingerprinting.

Do not infer “background playback guaranteed” from API presence. Use wording such as “browser supports media controls” and keep actual background behavior as a device-tested capability.

---

## 10. Testing strategy

### 10.1 Unit tests

Add/extend tests for:

- `AudioPlaybackService.init()` creates exactly one audio element even when called more than once.
- Multiple route/provider mounts do not create duplicate audio elements.
- Direct audio and HLS use the same element identity.
- Switching direct → HLS → direct destroys old HLS controller and does not leak listeners.
- `MediaSession` play callback always calls play; pause callback always calls pause; callbacks are not toggles.
- Next/previous callbacks delegate to the existing queue path exactly once.
- `seekto` ignores `NaN`, `Infinity`, negative invalid inputs and out-of-range positions safely.
- Metadata is replaced when track changes and cleared when the session ends.
- Media Session API missing / partial does not break playback.
- `pagehide` persists state but does not pause or destroy the audio element.
- `visibilitychange` hidden does not pause the audio element.
- A stale Listen extraction cannot replace the newest selected track.
- Autoplay rejection becomes a clear blocked/ready-to-play state, not an unhandled exception.
- Expired stream error does not create a parallel engine or infinite retry.

Use mocks for `HTMLAudioElement`, `navigator.mediaSession`, Hls.js and browser lifecycle events. Ensure tests validate observable state transitions, not only that methods were called.

### 10.2 Real-device Android matrix

At minimum test:

| Device/browser | Test cases |
|---|---|
| Android phone + current Chrome stable | Start Listen, Home, open another app, lock screen, notification controls, headset controls |
| Android phone + installed TM-Youtube PWA | Repeat the same tests from standalone display mode |
| Android phone + Samsung Internet (if in target audience) | Background + lock screen + media controls |
| Android 17 available QA device | Verify browser-managed background audio and note any OS-specific constraints |

For each test record:
- device model / Android version;
- browser version;
- installed PWA vs browser tab;
- source type: direct audio vs HLS;
- duration played in background;
- whether lock-screen metadata and controls appeared;
- whether controls changed the actual app state;
- whether audio stopped after screen-off / another app / network interruption;
- battery optimization state.

### 10.3 iOS matrix

Test Safari tab and Home Screen PWA independently:

- start audio from a direct user tap;
- switch app;
- lock screen;
- use Control Center play/pause;
- use headset controls;
- pause then resume after a short delay;
- next/previous at track end;
- background and return after a longer interval.

Record limitations instead of adding hacks to conceal them.

### 10.4 Regression tests

Verify that this change does not regress:

- Listen from a YouTube video;
- switching Watch ↔ Listen;
- one active playback source at a time;
- player queue, repeat, shuffle and seek;
- local audio and OPFS playback;
- local video and HLS video playback;
- official YouTube IFrame Watch behavior;
- existing WASM runtime cache and service worker lifecycle;
- downloader policy and compliance gates.

---

## 11. Implementation phases

### Phase 0 — Audit and baseline

- Re-read current source files and all tests.
- Confirm singleton lifetime from `AppProviders` and root layout.
- Inspect current Media Session handlers and current HLS audio path.
- Add temporary diagnostic logging in development only; never log stream URLs, cookies, OAuth tokens or sensitive headers.
- Record baseline tests on a physical Android device.

**Exit criteria:** documented source ownership and a reproducible baseline.

### Phase 1 — One shared audio output

- Refactor HLS audio to attach to the singleton audio element.
- Remove the second audio-element creation path.
- Make direct, HLS and local audio source switching idempotent.
- Keep the same coordinator and player dock.
- Add single-element and HLS teardown tests.

**Exit criteria:** exactly one audio output element is active for every audio source type.

### Phase 2 — Harden Media Session

- Make Media Session ownership explicit for all audio source types.
- Change play/pause callbacks to explicit operations rather than toggles.
- Verify metadata, artwork, playbackState, positionState and seek handlers.
- Add safe per-action capability handling and cleanup.
- Ensure audio → video / YouTube embed → audio handoff replaces metadata and action handlers correctly.

**Exit criteria:** Android OS controls manipulate the same session and player state as the in-app controls.

### Phase 3 — Lifecycle and autoplay resilience

- Confirm no pause/teardown is triggered by hidden/pagehide/route changes.
- Ensure pagehide persists without stopping playback.
- Make delayed Listen extraction handle autoplay rejection cleanly.
- Add a visible one-tap Play fallback and stale-result protection.
- Restore after cold reload as paused, not autoplaying.

**Exit criteria:** app can move to background without app-authored pause; blocked autoplay has a clear recovery path.

### Phase 4 — Stream resilience and queue

- Handle HLS manifest/segment failures and direct URL expiry.
- Add a user-triggered refresh path for expired Listen streams.
- Use queue/coordinator methods for lock-screen next/previous.
- Prevent multiple overlapping extraction attempts for the same queue transition.

**Exit criteria:** track changes and temporary stream failures cannot create parallel players or stale playback.

### Phase 5 — Device QA and Settings visibility

- Add capability information and concise mobile hint.
- Complete Android browser-tab and installed-PWA test matrix.
- Complete iOS best-effort test matrix.
- Record known browser/OS limitations in project docs.

**Exit criteria:** tests and real-device evidence are attached to the implementation PR.

### Phase 6 — Optional native Android decision (not part of PWA implementation)

Only if PWA background playback is not reliable enough for the intended devices:

- Evaluate an Android wrapper / native companion.
- Use AndroidX Media3 `MediaSessionService` for the actual background playback session.
- Use a user-initiated foreground media playback service according to the Android version's requirements.
- Decide whether native owns the audio URL extraction or receives a validated, short-lived playback descriptor from the web layer.
- Ensure a strict single-owner handoff so WebView audio and native Media3 never play simultaneously.
- Keep this as a separate architectural phase and do not add native dependencies to the PWA-only build without approval.

---

## 12. Acceptance criteria

The task is complete only when all applicable criteria are met:

1. Android Chrome tab: user starts audio, switches to another app, and audio continues on tested supported devices.
2. Android installed PWA: same expected behavior when screen is locked, subject to documented device/browser limitations.
3. Android lock-screen/notification media controls show useful metadata when supported.
4. Play, pause, next, previous and seek controls operate on the one active session.
5. Direct audio and HLS audio use the same persistent HTMLAudioElement.
6. No duplicate audio element is created during route changes, track switches, HLS attach/detach or Media Session actions.
7. App does not pause merely because the page becomes hidden or receives pagehide.
8. App never attempts to autoplay after a cold reload without a fresh user action.
9. Delayed Listen extraction has a clear fallback when autoplay is blocked.
10. Expired/unavailable streams produce a recoverable message and do not create parallel playback.
11. iOS limitations are documented and tested; no claim of native-equivalent guarantees.
12. Existing player, queue, Watch, Listen, local media and downloader policies remain intact.
13. `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` pass, or any pre-existing failures are explicitly identified with evidence.
14. No cookies, OAuth tokens, stream authorization headers or signed URLs are written to logs, analytics or error telemetry.

---

## 13. Final delivery required from the coding agent

When implementation is complete, report:

1. Files changed and the reason for each change.
2. Which audio-element duplication was removed and how single ownership is guaranteed.
3. Media Session actions implemented and exact behavior.
4. Android physical-device test results, including device/browser/OS versions.
5. iOS test results and any limitations.
6. Typecheck/lint/test/build results.
7. Any remaining issue that needs a native Android implementation.
8. Confirmation that the YouTube Watch IFrame, Listen pipeline, downloader policy and existing local-first storage remain intact.

Do not report background playback as “fully supported” based only on unit tests or API presence. Separate automated test results from real-device observations.

---

## 14. Official references

Use current official documentation and re-check browser / Android version changes during implementation:

- MDN — Media Session API: https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API
- MDN — `MediaSession.setActionHandler()`: https://developer.mozilla.org/en-US/docs/Web/API/MediaSession/setActionHandler
- Chromium — Controlling Media Playback / Media Session: https://chromium.googlesource.com/chromium/src/+/HEAD/services/media_session/controlling_media_playback.md
- Android Developers — Background audio hardening (Android 17): https://developer.android.com/about/versions/17/changes/bg-audio
- Android Developers — Media3 background playback: https://developer.android.com/media/media3/session/background-playback
- Apple Developer — Configuring your app for media playback / AVAudioSession / Background Modes: https://developer.apple.com/documentation/avfoundation/configuring-your-app-for-media-playback

---

## 15. Final architectural decision

**For the current TM-Youtube PWA, optimize the existing `AudioPlaybackService` and Media Session path first.** It already owns a persistent audio element and has much of the Media Session behavior implemented. The key engineering work is to remove the separate HLS audio element, make Media Session action handling deterministic, preserve lifecycle behavior in the background, and validate on actual Android devices.

If the product later requires native-grade guarantees beyond what Android browsers/PWAs provide, add a separate Android Media3 background playback service. Do not try to simulate that service with a Service Worker or hidden browser activity.
