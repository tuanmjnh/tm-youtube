# TM Media PWA — Architecture & AI Implementation Specification

> **Status:** Architecture proposal v1.0  
> **Target:** Android-first installable PWA, built with Next.js App Router and TypeScript  
> **Product direction selected:** YouTube is a separate viewing area; Music is an independent audio product; Downloader supports multiple permitted sources through provider adapters.  
> **Important boundary:** YouTube playback must remain inside the official embedded player. Do not build YouTube audio extraction, YouTube background playback, YouTube offline/download, ad removal, or player modification into this product.

---

## 1. Product vision

Build a local-first media hub that combines:

1. **YouTube** — discover/search videos and watch them through the official YouTube Embedded Player.
2. **Music** — play user-owned/local audio, podcast/RSS enclosures, and third-party audio sources that explicitly allow playback. Support queue, playlists, repeat/shuffle, lock-screen controls, and background audio on supported Android browsers.
3. **Downloader** — inspect and download media from direct URLs and supported third-party providers where the user has the right and the source terms permit downloading. Support resumable transfers, format selection, OPFS storage, and export to the user's Downloads/files area.
4. **Library** — organize local media, playlists, history, favorites, and download records.
5. **PWA** — install on Android home screen, app-like navigation, offline app shell, and local media access.

The application is **local-first**: the user's media bytes should normally move directly from the origin to the user's browser/device. Vercel must not act as the default media proxy or as a long-running video download worker.

### 1.1 Product principles

- YouTube, Music, and Downloader are separate domain modules, not one shared extraction pipeline.
- A playback engine must not depend on the downloader engine.
- Use browser-native media playback whenever possible.
- Download incrementally to OPFS; do not collect large files into one in-memory `Blob` by default.
- Load Pyodide, yt-dlp-wasm, FFmpeg/WASM and site-specific extractors only on demand.
- Treat every provider as capability-limited and policy-aware.
- Never promise uninterrupted downloads after Android terminates the PWA.
- Keep the app useful without a login or cloud backend. Cloud sync can be added later.

## 2. Scope and compliance boundaries

### 2.1 YouTube module — official playback only

The YouTube area may provide:

- Search videos/channels/playlists with the YouTube Data API where configured.
- Display permitted metadata and thumbnails according to current YouTube API policies.
- Open and play videos through the official IFrame Player.
- Keep app-local navigation, manually created collections and links, subject to policy requirements.

The YouTube area must not:

- Extract or separately expose audio/video streams from YouTube.
- Provide audio-only or background playback of YouTube content.
- Download, cache, or offer offline copies of YouTube audiovisual content without explicit written approval from YouTube.
- Remove, hide, replace, or interfere with advertisements or player functionality.
- Use `yt-dlp`, `youtubei.js`, a proxy, or any other mechanism to bypass these restrictions.

Implement a hard provider rule: URLs identified as YouTube are routed to `youtube-viewer` and are excluded from the generic downloader. The rule must be enforced in UI and in the provider registry/API, not only hidden in the interface.

Official policy reference: <https://developers.google.com/youtube/terms/developer-policies>

### 2.2 Downloader — broad source coverage, not unrestricted extraction

“Broad” means a modular provider architecture that can support many source types. It does **not** mean every site can or should be downloaded. Each provider must declare its capabilities and policy state.

Allowed initial provider classes:

- Direct HTTP(S) file URLs where downloads are allowed.
- Podcast/RSS enclosure URLs where the publisher provides a downloadable media enclosure.
- Public, non-DRM HLS VOD/live streams where download is permitted by the source and rights holder.
- Public, non-DRM DASH streams where download is permitted by the source and rights holder.
- Additional `yt-dlp-wasm` extractors only after per-site terms, technical feasibility, and licensing have been reviewed.
- A separately deployed Node/Python helper for sources that cannot be handled safely in the browser, where permitted.

Do not implement DRM circumvention, authentication bypass, paywall circumvention, access-control evasion, or downloading that violates the source's terms or the user's rights. Do not assume that a URL being technically accessible means it is permitted to download.

### 2.3 Background execution limitations

- Background audio and background downloading are different capabilities.
- Audio playback can continue while the PWA is backgrounded on supported Android browsers when playback is started by a user gesture and the media element remains active.
- `Media Session API` exposes metadata and operating-system media controls; it is not a mechanism for keeping arbitrary JavaScript alive.
- A service worker is for app-shell/offline/push/fetch behavior. Do not use it as a long-running audio player or assume it can host a persistent download loop.
- Android may suspend or terminate a PWA/tab to reclaim memory or battery. Persist download job state and partial file progress so the user can resume when the app is reopened.
- Optional Screen Wake Lock can reduce screen sleep while the app is visibly downloading, but it consumes battery and does not guarantee that the OS will keep the application alive.

## 3. Recommended technology stack

Use the latest stable compatible release at implementation time and commit the lockfile. Do not copy hard-coded package versions from old tutorials.

| Layer | Recommendation | Purpose |
|---|---|---|
| Framework | Next.js App Router + React + TypeScript | PWA UI, SSR for public shell/metadata and a small BFF |
| Styling | Tailwind CSS + shadcn/ui (Radix primitives) | Responsive mobile-first UI and accessible controls |
| State | Zustand | UI state, global player state, app preferences |
| Server/cache state | TanStack Query | YouTube API results, remote provider metadata, optional sync |
| Validation | Zod | Input validation, provider contracts, API payloads |
| IndexedDB | Dexie | Typed local database for metadata, queue, playlists, jobs |
| OPFS | Browser File System API | Large files, chunks and intermediate media stored privately by origin |
| PWA / Service worker | Serwist (`@serwist/next`) or a small custom SW | Precache app shell, runtime cache rules, push events if required |
| Audio playback | `HTMLAudioElement` | Main audio playback engine |
| Video playback | `HTMLVideoElement` | Direct/progressive video playback |
| HLS playback | Native HLS when available; hls.js where needed | HLS playback using MSE/Managed Media Source where supported |
| DASH playback | dash.js only when needed | DASH playback for compatible non-DRM sources |
| YouTube | YouTube IFrame Player API + optional YouTube Data API v3 | Official YouTube video viewing and discovery |
| Multi-site extraction | `@project516/yt-dlp-wasm` as an optional browser adapter | yt-dlp extraction in Pyodide/WASM for compatible, permitted sites |
| Browser transfer | Native Fetch Streams + OPFS writer | Chunked, resumable downloads |
| Media post-processing | Load FFmpeg WASM only on demand | Merge/transmux/convert only where necessary and permitted |
| Tests | Vitest + Playwright | Unit/integration/E2E and Android browser regression |
| Observability | Sentry or equivalent, privacy-filtered | Error reporting and performance diagnostics |

### 3.1 Why Next.js App Router

- Use Server Components for the app shell, static pages and server-rendered non-sensitive metadata.
- Use Client Components for audio/video elements, Media Session, IndexedDB, OPFS, workers and browser-only APIs.
- Keep all browser media engines behind client-only dynamic imports. Do not import Pyodide/FFmpeg into the main route bundle.
- The Next.js app may expose lightweight Route Handlers for configuration, optional account sync, and controlled metadata APIs.
- Do not run large extraction/download jobs inside Vercel Functions.

Next.js's official PWA guide documents manifest generation, service worker registration, secure deployment, and Serwist as an option for offline caching: <https://nextjs.org/docs/app/guides/progressive-web-apps>.

### 3.2 Why not use `ytdlp-nodejs` in the browser

`iqbal-rashed/ytdlp-nodejs` is a TypeScript wrapper around the yt-dlp executable. Its source imports Node APIs such as `child_process`, `fs`, and `stream`, and its install process manages a native yt-dlp binary. It is suitable for a Node server or a desktop/local helper, not a browser bundle.

Repository: <https://github.com/iqbal-rashed/ytdlp-nodejs>

For this project, treat it as a potential **Node helper adapter** only, not the client engine.

### 3.3 `yt-dlp-wasm` integration decision

Repository: <https://github.com/Project516/yt-dlp-wasm>

This project runs yt-dlp's Python code in Pyodide/WebAssembly inside a browser worker. It is not a pure JavaScript rewrite. It is worth a controlled proof of concept for multi-site extraction, but do not make it the only downloader engine.

Important constraints to capture in the implementation:

- The browser build requires a runtime with JSPI support. The project's current documentation lists minimum versions such as Chrome 137, Firefox 153 and Safari 27; use feature detection and the project's current compatibility table rather than browser user-agent checks.
- Browser cross-origin requests are subject to CORS. The project documents a self-hosted CORS proxy for browser operation.
- The package currently returns browser download data as `Uint8Array`; this can create memory pressure for large files. Do not use its full-file return path as the default for multi-gigabyte downloads.
- It has a combined `AGPL-3.0-or-later AND Unlicense` licensing declaration in its package metadata. Legal review is required before shipping it in a commercial or closed-source product. Assess distribution, modified-work and corresponding-source obligations; do not treat it as MIT.
- Its extractor coverage is not permission to download every website's media. Maintain the provider policy registry.
- Pin a tested version, keep an upstream-update process, and run a source compatibility test suite before upgrading.

The current GitHub releases page should be checked during implementation: <https://github.com/Project516/yt-dlp-wasm/releases>.

### 3.4 Why reference `siphon`

Repository: <https://github.com/maxgfr/siphon>

Use this repository as an architectural reference, not as a dependency to copy wholesale. Particularly useful ideas:

- `web/inbrowser.js`: an in-tab download backend and job abstraction.
- `web/net.js`: explicit direct-fetch/CORS-fallback decisions.
- `web/store.js`: streaming writes to OPFS, with an in-memory fallback.
- A capability boundary between browser and optional server helper.

The repository is MIT-licensed, but review individual files and their current state before adapting code. Keep attribution and license notices when copying any code.

## 4. High-level architecture

```mermaid
flowchart TD
  UI[Next.js PWA UI] --> APP[Application Facade / Use Cases]
  APP --> YT[YouTube Module]
  APP --> MUSIC[Music Module]
  APP --> DL[Downloader Module]
  APP --> LIB[Library Module]

  YT --> YTAPI[YouTube Data API]
  YT --> YTPLAYER[Official YouTube IFrame Player]

  MUSIC --> PLAYBACK[Playback Engine]
  PLAYBACK --> AUDIO[HTMLAudioElement]
  PLAYBACK --> VIDEO[HTMLVideoElement]
  PLAYBACK --> SESSION[Media Session API]
  PLAYBACK --> HLS[HLS Adapter]
  PLAYBACK --> DASH[DASH Adapter]

  DL --> REG[Provider Registry + Policy Gate]
  REG --> DIRECT[Direct HTTP Provider]
  REG --> RSS[Podcast/RSS Provider]
  REG --> HLSDL[HLS Provider]
  REG --> DASHDL[DASH Provider]
  REG --> YTDLP[Optional yt-dlp-wasm Worker]
  DL --> TRANSFER[Transfer Manager]
  TRANSFER --> OPFS[OPFS Streaming Writer]
  TRANSFER --> JOBDB[IndexedDB Job Metadata]
  DL --> POST[Optional FFmpeg WASM Post-process]

  LIB --> DB[Dexie / IndexedDB]
  LIB --> OPFS
  APP --> API[Next.js BFF APIs]
  API --> SYNC[Optional User Sync]
  API --> YTAPI
  API -. optional .-> HELPER[Self-hosted Extractor Helper]
```

### 4.1 Runtime separation

| Runtime | Responsibilities | Must not do |
|---|---|---|
| Main browser thread | UI, navigation, media elements, user gestures, Media Session, lightweight state | Parse huge manifests, heavy extraction, full-file buffering, FFmpeg |
| Dedicated Web Worker | yt-dlp-wasm/Pyodide, parsing, hashing, segment planning, download coordination where compatible | DOM access, UI rendering |
| OPFS | Partial and completed download bytes, temporary segments, generated output | User-visible library metadata as the only source of truth |
| IndexedDB | Job state, playlists, metadata, preferences, provider state | Store multi-GB media blobs as the standard path |
| Service worker | Precache app shell, safe runtime caching, push notifications, notification click handling | Persistent music playback, long-running download worker |
| Next.js/Vercel | App delivery, small BFF, configuration, optional user sync | Default media proxy, long-running yt-dlp/FFmpeg processing |
| Optional dedicated helper | Heavy extraction and media processing for allowed sources | Open proxy, arbitrary URL fetch, unrestricted cookie forwarding |

## 5. Application modules

### 5.1 Information architecture and routes

Recommended mobile-first route map:

```text
/
  /home
  /youtube
    /youtube/search?q=...
    /youtube/watch/[videoId]
    /youtube/channel/[channelId]
    /youtube/playlist/[playlistId]
  /music
    /music/now-playing
    /music/playlist/[playlistId]
    /music/podcasts
  /downloads
    /downloads/[jobId]
  /library
    /library/audio
    /library/video
    /library/playlists
    /library/history
  /settings
    /settings/storage
    /settings/providers
    /settings/pwa
    /settings/about
  /share/ingest
```

Bottom navigation on phones: **Home · YouTube · Music · Downloads · Library**. Settings and account live under a secondary menu. The mini-player is persistent above the bottom navigation when an app-owned audio item is playing. YouTube playback uses its own visible viewing page and does not feed into the Music mini-player.

### 5.2 Shared application shell

Responsibilities:

- Responsive layout and navigation.
- Install/update PWA affordances.
- Offline/online status and storage availability.
- Global error boundary and toast system.
- Persistent Music mini-player.
- Download queue summary.
- Theme and accessibility settings.

Do not mount the YouTube IFrame Player globally. Mount it only inside the YouTube watch route.

### 5.3 YouTube module

Components:

- `YouTubeSearchPage`
- `YouTubeSearchResults`
- `YouTubeVideoCard`
- `YouTubeWatchPage`
- `YouTubeIframePlayer`
- `YouTubeChannelPage`
- `YouTubePlaylistPage`

Services:

- `YouTubeDataApiClient`
- `YouTubeSearchService`
- `YouTubePlayerController`
- `YouTubePolicyGuard`

Use the official IFrame Player API for rendering. Use YouTube Data API v3 only for supported discovery/metadata features. Restrict browser API keys by origin and API; alternatively proxy search calls through a small server endpoint to protect quota and centralize rate limits. Never embed a private server credential in a `NEXT_PUBLIC_` variable.

YouTube data retention must follow the current Developer Policies. Do not use the application's generic media cache to cache YouTube audiovisual bytes or treat thumbnails/metadata as unrestricted permanent content.

### 5.4 Music module

Submodules:

- `AudioLibrary`: user-owned/local audio.
- `PodcastCatalog`: RSS feeds and enclosure metadata.
- `MusicQueue`: ordered queue, repeat, shuffle, next/previous.
- `NowPlaying`: artwork, title, artist, progress, controls.
- `PlaybackHistory`: local history and optional cloud sync.
- `SleepTimer`: stop playback after a configured duration.

V1 audio source types:

1. Local file selected by the user.
2. OPFS completed download.
3. Direct audio URL where CORS/range/access behavior supports playback.
4. RSS enclosure URL from a publisher.
5. HLS audio stream only after a separate compatibility test.

One persistent `AudioElementController` should be owned by a top-level client provider in the root app layout. Keep the actual `<audio>` element mounted while navigating between Music routes. Route changes must not recreate the element or interrupt playback. Do not place this provider inside pages that unmount during navigation.

### 5.5 Video module (non-YouTube sources)

- Use `<video>` with native controls or custom controls.
- Prefer progressive MP4/WebM where supported.
- Use native HLS when available; use hls.js only where its MSE/Managed Media Source path is required and supported.
- Add dash.js only if a confirmed product requirement needs DASH playback. Do not add it to the first bundle by default.
- Use `navigator.mediaCapabilities.decodingInfo()` (feature-detected) to estimate smooth/power-efficient decode capability before suggesting high resolutions.
- DRM-protected streams are out of scope for the generic player and downloader.

### 5.6 Downloader module

Downloader is an orchestration layer over provider adapters. It must not contain a single monolithic `download(url)` implementation that assumes all sources behave the same.

Core use cases:

- `inspectSource(url)`
- `resolveSource(url, options)`
- `listFormats(source)`
- `createDownloadJob(source, format)`
- `startDownload(jobId)`
- `pauseDownload(jobId)`
- `resumeDownload(jobId)`
- `cancelDownload(jobId)`
- `retryDownload(jobId)`
- `exportDownloadedFile(jobId)`
- `deleteDownloadedFile(jobId)`

Provider registry must identify the source before any extractor is invoked. A provider returns a normalized media descriptor and a capability report.

Provider types:

| Provider | Initial role | Default execution |
|---|---|---|
| `direct-http` | Direct MP3/MP4/other file URL | Browser Fetch + OPFS |
| `rss-podcast` | Podcast enclosure | Browser Fetch + OPFS |
| `hls` | Non-DRM HLS stream | Browser worker + segment writer; optional remux |
| `dash` | Non-DRM DASH stream | Browser worker + segment writer; optional mux |
| `yt-dlp-wasm` | Supported third-party extractors after policy check | Dedicated Worker, loaded on demand |
| `remote-helper` | Allowed sources requiring native runtime or server network access | Authenticated self-hosted helper |
| `youtube` | No downloader capability | YouTube module only; reject download request |

Example normalized descriptor:

```ts
export interface MediaSourceDescriptor {
  id: string;
  providerId: string;
  canonicalUrl: string;
  title: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  mediaType: 'audio' | 'video' | 'audio-video' | 'unknown';
  transport: 'progressive' | 'hls' | 'dash' | 'segments' | 'unknown';
  formats: MediaFormatDescriptor[];
  capabilities: {
    canPlay: boolean;
    canDownload: boolean;
    canResume: boolean;
    requiresMux: boolean;
    requiresProxy: boolean;
    requiresHelper: boolean;
  };
  policy: {
    status: 'allowed' | 'restricted' | 'blocked' | 'needs-review';
    reasonCode?: string;
    termsUrl?: string;
  };
  expiresAt?: number;
}

export interface MediaFormatDescriptor {
  id: string;
  label: string;
  container?: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  bitrate?: number;
  fileSizeBytes?: number;
  isMuxed: boolean;
  directUrl?: string;
  requiresMux: boolean;
}
```

Never persist expiring signed media URLs for a long time. Store the source URL and re-resolve when a URL expires.

## 6. Extractor and policy architecture

### 6.1 Provider interface

```ts
export interface SourceProvider {
  id: string;
  displayName: string;
  match(input: URL): Promise<boolean> | boolean;
  inspect(input: URL, context: ProviderContext): Promise<MediaSourceDescriptor>;
  getCapabilities(): ProviderCapabilities;
}

export interface ProviderContext {
  signal: AbortSignal;
  userInitiated: boolean;
  policyRegistry: ProviderPolicyRegistry;
  network: NetworkAdapter;
}
```

Each provider must declare:

- Supported hosts and URL patterns.
- Supported operations: inspect, play, download, resume, mux.
- Whether direct browser CORS is required.
- Whether a proxy/helper is required.
- Authentication requirements and whether credentials are supported.
- Terms/policy reference and review status.
- Known limitations, rate limits, file size constraints and test fixtures.

### 6.2 Policy registry

Before any provider runs:

1. Parse and normalize URL with the WHATWG `URL` API.
2. Require `https:` by default; allow `http:` only when a product requirement justifies it and show a warning.
3. Match known hosts and provider.
4. Apply deny rules (including YouTube audiovisual download/background extraction).
5. Check provider's policy status and capability for the requested operation.
6. Return an actionable refusal for blocked/restricted sources; do not silently fall back to a different extractor to bypass the policy.

Suggested policy codes:

- `YOUTUBE_OFFICIAL_PLAYER_ONLY`
- `SOURCE_DOWNLOAD_NOT_PERMITTED`
- `SOURCE_TERMS_UNKNOWN`
- `DRM_OR_PROTECTED_MEDIA`
- `AUTH_REQUIRED_NOT_SUPPORTED`
- `CORS_BLOCKED`
- `FORMAT_UNSUPPORTED`
- `EXTRACTOR_UNAVAILABLE`

### 6.3 yt-dlp-wasm adapter

Load the engine only after the user selects a supported non-YouTube source and chooses Inspect/Download.

Recommended implementation boundary:

```text
Downloader UI
  -> DownloaderUseCases
    -> ProviderRegistry
      -> YtDlpWasmProvider
        -> Worker RPC
          -> Pyodide + yt-dlp-wasm
```

Implementation notes:

- Worker owns initialization and termination of one yt-dlp-wasm instance.
- Report initialization/download progress to UI using typed messages.
- Provide a cancel path that terminates the worker when the operation cannot be aborted safely.
- Reuse `extractInfo()` results when passing info into `download()` to avoid redundant extraction when possible.
- Keep the runtime and WASM assets off the initial app bundle; show a one-time first-use loading state.
- Do not assume `download()` streams to OPFS; current browser API returns file data as `Uint8Array`. Use only for size-limited sources or a tested streaming adaptation. Use the custom transfer engine for large direct/segment-based downloads.
- Do not write browser cookies or user-supplied cookie text into IndexedDB/localStorage. If an advanced authenticated workflow is added, make the risk explicit and keep credentials in memory only by default.
- Do not put a shared secret in browser code. Any key delivered to a client can be extracted by that client.

### 6.4 CORS proxy / remote helper

A browser cannot read a cross-origin response unless the target permits it or a permitted proxy/helper is used. Do not implement an anonymous open proxy.

If a proxy is needed:

- Prefer an owner-controlled Cloudflare Worker or dedicated service over a public proxy.
- Require a user/session token and origin allowlist; rate-limit requests.
- Restrict targets to provider-approved hostnames and `http(s)`.
- On server-side fetch, resolve DNS and block loopback, private, link-local, multicast and cloud metadata addresses; re-check redirects and the final resolved address to reduce SSRF/DNS-rebinding risks.
- Do not forward Authorization/Cookie headers across host boundaries. Bind credentials to the exact host and strip them on cross-origin redirects.
- Log request IDs and safe hostnames only; redact signed URLs, query secrets, cookie values and access tokens.
- Set conservative response size/time limits. Reject unknown binary hosts, arbitrary schemes and local-network targets.
- Clearly identify when traffic is routed through the helper so the user understands who can observe the URL/metadata.

For Android PWA, a desktop localhost Node/Python helper is not a practical primary fallback. If a remote helper is offered, it must be self-hosted/controlled, policy-compliant, protected and independently deployable. Do not place long-running yt-dlp/FFmpeg jobs in Vercel Functions.

## 7. Playback architecture

### 7.1 Single playback service

Create a domain-level playback service with one long-lived audio element and a separate video controller.

```text
PlaybackProvider (mounted in app/layout)
  ├─ AudioPlaybackService
  │    ├─ HTMLAudioElement (persistent)
  │    ├─ QueueController
  │    ├─ MediaSessionController
  │    └─ AudioSourceResolver
  └─ VideoPlaybackService
       ├─ HTMLVideoElement (mounted in viewing page)
       ├─ HlsAdapter
       └─ DashAdapter (optional)
```

Rules:

- Do not use one audio element per track card.
- Route navigation must not remount the global audio element.
- Use a stable player service instance; React state should subscribe to its events rather than own the media element lifecycle.
- Always start playback in response to a user action to satisfy autoplay restrictions.
- Handle `play`, `pause`, `playing`, `waiting`, `stalled`, `timeupdate`, `durationchange`, `ended`, `error`, `seeking`, and `volumechange`.
- Save playback position periodically (throttled) and on `pause`, `pagehide`, and track changes. Do not rely on `beforeunload` alone.
- Restore app-owned audio sessions on reopening only after a user gesture if the browser blocks autoplay.

### 7.2 Media Session API

When available, update:

- `navigator.mediaSession.metadata` with title, artist, album, artwork.
- `navigator.mediaSession.playbackState` with playing/paused/none.
- `setActionHandler('play' | 'pause' | 'stop' | 'previoustrack' | 'nexttrack' | 'seekbackward' | 'seekforward' | 'seekto')`.
- `setPositionState()` when duration and playback position are valid.

Guard each feature because Media Session support varies by browser. Clear metadata/action handlers when no app-owned audio session is active. Do not register the Music session for YouTube playback.

### 7.3 Audio background behavior

For Android-first acceptance:

- User taps Play in the installed PWA.
- User switches to another application or locks the display.
- Audio continues when supported by Android Chrome/WebView and the device's battery/background policy.
- Lock-screen/notification media controls can play/pause/skip when Media Session is supported.
- Incoming calls, other audio apps, Bluetooth changes and headset disconnection must pause or respond according to browser/OS behavior and product preference.

Do not advertise “guaranteed background audio on every phone”. Test installed PWA and normal Chrome tab separately on real Android devices.

### 7.4 Queue and playback state

Suggested state:

```ts
export type PlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';

export interface PlaybackState {
  status: PlaybackStatus;
  currentTrackId?: string;
  currentSourceId?: string;
  positionSeconds: number;
  durationSeconds?: number;
  volume: number;
  muted: boolean;
  repeat: 'off' | 'one' | 'all';
  shuffle: boolean;
  queueTrackIds: string[];
  queueIndex: number;
  lastErrorCode?: string;
}
```

V1 queue rules:

- One active audio playback session.
- Add next / add to queue / remove / clear.
- Repeat off, repeat one, repeat all.
- Shuffle must preserve the original queue order for restoration.
- On track error, present a retry/skip choice; do not silently skip an arbitrary number of tracks.

## 8. Downloader transfer architecture

### 8.1 Download job state machine

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> inspecting
  inspecting --> ready
  inspecting --> failed
  ready --> downloading
  downloading --> paused
  downloading --> merging
  downloading --> completed
  downloading --> failed
  downloading --> canceled
  paused --> downloading
  merging --> completed
  merging --> failed
  failed --> queued: retry
  completed --> deleted
  canceled --> queued: retry
```

Persist state changes to IndexedDB. Use OPFS for partial bytes. The database is the job index; OPFS is the file-byte store.

### 8.2 Job model

```ts
export interface DownloadJob {
  id: string;
  sourceUrl: string;
  providerId: string;
  sourceTitle: string;
  formatId: string;
  outputName: string;
  outputMimeType?: string;
  status: 'queued' | 'inspecting' | 'ready' | 'downloading' | 'paused' |
          'merging' | 'completed' | 'failed' | 'canceled' | 'deleted';
  bytesDownloaded: number;
  totalBytes?: number;
  progressRatio?: number;
  createdAt: number;
  updatedAt: number;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  opfsKey?: string;
  resumeData?: {
    etag?: string;
    lastModified?: string;
    acceptsRanges?: boolean;
    nextByteOffset?: number;
    segmentIndex?: number;
    manifestFingerprint?: string;
  };
}
```

### 8.3 Streaming to OPFS

For a direct progressive URL:

1. Issue `HEAD` or a small range request when supported to inspect content length, content type, validators and byte-range support.
2. Ask for storage estimate and confirm there is enough approximate headroom for the selected file.
3. Create an OPFS file and open a writable stream.
4. Fetch the resource with `ReadableStream` and write chunks as they arrive.
5. Persist byte count/progress to IndexedDB at a throttled interval, not on every chunk.
6. On completion close the writable handle and verify the final size.
7. On recoverable network failure, retain partial bytes and save ETag/Last-Modified/range state.
8. On resume, send `Range: bytes=<offset>-` and `If-Range` when a validator exists. Verify `206 Partial Content` and `Content-Range`. If the server ignores Range or the validator changes, restart from zero instead of appending corrupt data.

Do not buffer an entire multi-gigabyte file into `arrayBuffer()`, `Blob[]`, or a worker message.

### 8.4 HLS and DASH downloads

- Parse manifests in a worker.
- Start with non-DRM VOD; live capture and complex live-window handling are later phases.
- Persist segment map and completed segment identifiers so the job can resume at segment boundaries.
- Verify the target origin and playlist segment origins against provider policy.
- Respect signed URL expiry and re-resolve when required.
- Do not download encrypted/DRM content or implement key extraction/circumvention.
- Segment assembly/remux is not the same as simple concatenation. Use FFmpeg WASM or a dedicated tested transmuxer only when necessary.
- Keep all intermediate fragments in a per-job temporary OPFS directory; clean them after successful finalization or explicit cancellation.

### 8.5 FFmpeg WASM

- Lazy-load only when format selection requires merge/remux/transcode.
- Never include its core in the initial route chunk.
- Warn users before high-memory operations on mobile.
- Prefer stream-copy/remux over transcode when possible.
- Define a conservative mobile file-size threshold based on device tests; this must be configurable, not assumed safe universally.
- If processing fails, preserve original downloaded streams and offer them separately when lawful and useful.
- On Android, start with direct progressive downloads and avoid merge-heavy formats in V1.

### 8.6 Exporting files to the user

OPFS is origin-private and is not the user's visible Downloads folder. Provide an explicit **Save to device** action:

1. Use File System Access API save picker when feature-detected and supported.
2. Otherwise export via a browser download link/object URL for manageable file sizes.
3. For very large files, investigate a tested streamed same-origin export route or a platform-specific native wrapper; do not silently materialize several GB in JS memory.
4. On Android, test the actual saved file location and filename behavior with installed Chrome PWA.

Show two distinct states in the UI:

- **Stored in app** — file exists in OPFS and is available to the app.
- **Saved to device** — user explicitly exported it to an external user-visible location.

### 8.7 Android background download expectations

V1 must describe downloads as **foreground/resumable**, not guaranteed background jobs.

- When the app is visible, download in a dedicated worker and optionally offer “Keep screen awake while downloading” using Screen Wake Lock where supported.
- If the page becomes hidden, continue only while the browser allows it; persist state continuously enough to recover.
- If Android kills the process, mark interrupted jobs as resumable at next launch.
- Do not promise that Background Sync or a service worker can complete a long video download after the page is closed.
- Cloud-side downloads, if later introduced, are a separate remote job system, not the PWA's local transfer manager.

## 9. Storage architecture

### 9.1 Storage allocation

| Storage | Use | Avoid |
|---|---|---|
| `localStorage` | Tiny preferences only (theme, last selected tab) | Media bytes, playlists, credentials, job state |
| IndexedDB via Dexie | Tracks metadata, playlists, queue, jobs, provider settings, history | Multi-GB file content as default |
| OPFS | Downloaded files, partial files, segment fragments, mux intermediates | User-visible file browsing; it is private to the origin |
| Cache Storage | App shell and static assets | Signed media URLs, YouTube media, private responses, user downloads by default |
| Cloud DB (optional later) | User profile, syncable playlist metadata, preferences | User's downloaded audio/video bytes by default |

OPFS and IndexedDB share browser storage quota/eviction management. The app must use `navigator.storage.estimate()` and may request `navigator.storage.persist()` after explaining why. A persistent-storage request is not guaranteed to be granted; all writes must handle `QuotaExceededError` and the UI must support cleanup.

### 9.2 Dexie schema proposal

```ts
class MediaDatabase extends Dexie {
  tracks!: Table<TrackRecord, string>;
  playlists!: Table<PlaylistRecord, string>;
  playlistItems!: Table<PlaylistItemRecord, string>;
  downloadJobs!: Table<DownloadJob, string>;
  providerConfigs!: Table<ProviderConfigRecord, string>;
  playbackState!: Table<PlaybackStateRecord, string>;
  history!: Table<HistoryRecord, string>;
  favorites!: Table<FavoriteRecord, string>;
  appSettings!: Table<AppSettingRecord, string>;
}
```

Suggested indexes:

- `tracks`: `id`, `sourceType`, `createdAt`, `lastPlayedAt`, `title`
- `playlists`: `id`, `updatedAt`, `name`
- `playlistItems`: `id`, `[playlistId+position]`, `trackId`
- `downloadJobs`: `id`, `status`, `createdAt`, `updatedAt`, `providerId`
- `history`: `id`, `playedAt`, `trackId`

Use explicit Dexie migrations. Never silently drop data when a schema changes.

### 9.3 Quota and cleanup UX

Settings → Storage should show:

- Estimated storage used and quota (clearly labelled as estimates).
- OPFS downloaded file usage where enumerable.
- Completed downloads, partial downloads and temporary fragments separately.
- Clear selected file, clear failed jobs, clear temporary files, clear all app data.
- Last storage check and whether persistent storage was granted.

Do not automatically delete completed user files without a clear retention setting and user consent. Temporary failed fragments can have a configurable cleanup policy.

## 10. PWA architecture

### 10.1 Manifest

Use `app/manifest.ts` and provide:

- `name`, `short_name`, `description`
- `start_url: "/home"` or `/` with stable landing route
- `scope: "/"`
- `display: "standalone"`
- `theme_color`, `background_color`
- 192x192 and 512x512 icons; include maskable icon variants
- shortcuts to Music, YouTube and Downloads where supported
- optional `share_target` for Android share sheet: accept text/URL and route to `/share/ingest`

Use HTTPS in production. Provide an in-app install guide because `beforeinstallprompt` is not a universal cross-platform flow.

### 10.2 Service worker

Use Serwist if its current release supports the selected Next.js/Turbopack configuration. Prefer Serwist's configurator mode where applicable; otherwise use its documented integration for the chosen bundler. Keep the implementation behind a small `PwaRegistration` component and do not couple feature modules to Serwist internals.

Service worker responsibilities:

- Precache critical app shell and static icons/fonts.
- Runtime-cache only explicitly selected static assets and safe public metadata endpoints.
- Use network-first for navigations where stale route content would be confusing; use cache-first for immutable hashed assets.
- Display offline fallback page and allow local Music/Library/Downloads to open offline when their data/files exist.
- Handle `push` and `notificationclick` only if cloud notifications are added.
- Notify the UI when an updated worker is waiting; ask before activating if it might interrupt an active app session.

Do not cache:

- YouTube video/audio streams or player responses.
- Signed media URLs or media response bodies by default.
- Cookie-bearing or authenticated responses.
- Arbitrary extractor/network responses.
- User downloads (those belong in OPFS).

Do not put audio playback or long-running download logic in the service worker.

### 10.3 Offline capabilities

Works offline:

- App shell and navigation.
- Local library metadata.
- Files already completed and stored in OPFS.
- Playlists/queue metadata.
- Settings.

Does not work offline unless explicitly cached/available:

- YouTube search/player content.
- Remote streams and podcast feeds.
- Source extraction/resolution.
- New downloads.
- Remote account synchronization.

## 11. Next.js project organization

Suggested modular structure:

```text
src/
  app/
    (app)/
      layout.tsx
      home/page.tsx
      youtube/
        page.tsx
        search/page.tsx
        watch/[videoId]/page.tsx
        channel/[channelId]/page.tsx
        playlist/[playlistId]/page.tsx
      music/
        page.tsx
        now-playing/page.tsx
        playlist/[playlistId]/page.tsx
        podcasts/page.tsx
      downloads/
        page.tsx
        [jobId]/page.tsx
      library/
        page.tsx
        audio/page.tsx
        video/page.tsx
        playlists/page.tsx
        history/page.tsx
      settings/
        page.tsx
        storage/page.tsx
        providers/page.tsx
    api/
      health/route.ts
      youtube/search/route.ts       # optional BFF
      sync/route.ts                 # optional, later phase
      extractor/resolve/route.ts    # optional dedicated helper only; not a Vercel media proxy
    manifest.ts
    layout.tsx
    globals.css
  modules/
    youtube/
      components/
      services/
      api/
      schemas/
      policies/
    music/
      components/
      playback/
      queue/
      services/
      schemas/
    video/
      components/
      playback/
      adapters/
    downloader/
      components/
      application/
      domain/
      providers/
        direct-http/
        rss-podcast/
        hls/
        dash/
        yt-dlp-wasm/
        remote-helper/
      transfer/
      storage/
      workers/
      policies/
    library/
      components/
      services/
      schemas/
    pwa/
      components/
      registration/
      service-worker/
    storage/
      db/
      opfs/
      migrations/
    shared/
      components/
      hooks/
      schemas/
      types/
      utils/
  server/
    youtube/
    sync/
    security/
    config/
public/
  icons/
  images/
  offline.html
  sw.js                         # generated output; not hand-edited
```

Keep the service worker source in the path required by the chosen Serwist setup; the generated `public/sw.js` must not be manually maintained.

### 11.1 Import boundaries

- `modules/youtube` cannot import downloader providers.
- `modules/music` can consume normalized app-owned `PlayableSource`, but never YouTube extracted stream URLs.
- `modules/downloader` cannot call YouTube extraction.
- `storage` cannot import React components.
- Server modules cannot import browser-only OPFS/player/worker modules.
- Browser-only modules must be dynamically imported behind client boundaries.
- All provider adapters return domain models, never provider-specific objects to UI components.

## 12. Core domain models

### 12.1 Playable source

```ts
export interface PlayableSource {
  id: string;
  kind: 'local-file' | 'opfs-file' | 'direct-audio' | 'podcast' | 'hls-audio' | 'direct-video' | 'hls-video';
  url?: string;
  opfsKey?: string;
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  mimeType?: string;
  durationSeconds?: number;
  sourceProviderId: string;
  rights: 'user-owned' | 'licensed' | 'publisher-provided' | 'unknown';
}
```

Do not create a `PlayableSource` from a YouTube audiovisual stream. YouTube remains its own embedded player domain object.

### 12.2 Provider capabilities

```ts
export interface ProviderCapabilities {
  inspect: boolean;
  playAudio: boolean;
  playVideo: boolean;
  download: boolean;
  resume: boolean;
  playlist: boolean;
  requiresCors: boolean;
  requiresWorker: boolean;
  requiresServerHelper: boolean;
  maxRecommendedBrowserFileBytes?: number;
}
```

### 12.3 App events

Use a typed event bus or domain event interface for:

- `playback:track-changed`
- `playback:state-changed`
- `download:job-created`
- `download:progress`
- `download:completed`
- `download:failed`
- `storage:quota-warning`
- `pwa:update-available`

Throttle high-frequency progress events to avoid rerendering the entire app for each network chunk.

## 13. API and backend design

### 13.1 Vercel responsibilities

Keep Vercel endpoints short and stateless:

- Health/config endpoint.
- Optional YouTube Data API BFF (quota protection and key restrictions).
- Optional account and playlist sync.
- Optional telemetry endpoint with privacy controls.
- Feature/provider catalog endpoint.

Do not use Vercel as the main video/audio relay or long-running extractor. Current Vercel Function constraints include deployment bundle and duration limits, and a streamed request is still subject to the function's maximum duration. Review current limits before deployment: <https://vercel.com/docs/functions/limitations>.

### 13.2 Optional cloud sync

Do not require MongoDB in V1. Add MongoDB Atlas only when cross-device accounts/sync are needed.

Possible collections later:

- `users`
- `user_preferences`
- `user_playlists`
- `user_playlist_items`
- `user_favorites`
- `user_playback_progress`
- `user_device_sync_state`

Do not upload media file bytes to MongoDB. Do not sync provider cookies, signed media URLs, or temporary direct stream URLs. YouTube API data must follow YouTube retention/deletion policy.

### 13.3 Optional remote extractor helper

If the product later needs a remote yt-dlp native helper:

- Deploy separately (container/VM or a suitable long-running service).
- Use `yt-dlp` plus a supported JS runtime and FFmpeg only where required.
- `ytdlp-nodejs` may wrap the native yt-dlp executable in Node, but it does not turn yt-dlp into browser JavaScript.
- Require auth, per-user quotas, concurrency limits, source allowlists, job TTLs, and SSRF protection.
- Prefer metadata/format resolution and direct browser transfer when that works. Only proxy bytes through the helper when browser CORS/source constraints make it necessary and the source's terms permit it.

## 14. Security and privacy requirements

- Validate every URL on both client and server.
- Prevent SSRF in all server-side URL fetchers, including redirects and DNS rebinding.
- Do not expose provider secrets, server tokens, private API credentials or VAPID private keys to the browser.
- Assume all `NEXT_PUBLIC_*` variables are public.
- Restrict YouTube API key by referrer and enabled API.
- Treat media titles, filenames, subtitles, thumbnails and metadata as untrusted input.
- Sanitize filenames; reject path traversal, control characters and dangerous extensions.
- Never render provider metadata as raw HTML.
- Validate MIME type and content signature where practical; do not trust filename extension alone.
- Avoid automatic downloads; require explicit user action.
- Provide an explanation when a provider requires a proxy/helper.
- Redact query tokens, signed URLs and cookies from logs and crash reports.
- Use CSP and strict security headers. Only permit iframe origins required for the official YouTube player.
- Use an explicit allowlist for remote images (or a safe image proxy) rather than allowing arbitrary remote image URLs.
- Avoid third-party public CORS proxies by default.
- Add dependency and license audits to CI, especially for yt-dlp-wasm, FFmpeg WASM and copied code.

## 15. Performance strategy

### 15.1 First-load bundle

- Keep initial app shell small.
- Lazy-load YouTube IFrame API only in YouTube routes.
- Lazy-load hls.js/dash.js only when a corresponding stream is opened.
- Lazy-load Pyodide/yt-dlp-wasm only after user starts a compatible extraction.
- Lazy-load FFmpeg WASM only when merging/transcoding is needed.
- Do not precache WASM engines in the initial install cache; optionally cache after explicit first use if license, storage and versioning allow.

### 15.2 Android memory and battery

- Default to one active download at a time on mobile.
- Avoid multiple simultaneous Pyodide/FFmpeg workers.
- Prefer direct progressive media playback/download over remux/transcode.
- Use `MediaCapabilities` to help choose playable resolution and codec.
- Terminate workers and release object URLs/MediaSource buffers when no longer needed.
- Keep progress writes throttled and UI updates coarse-grained.
- Warn before large conversion jobs; do not assume a phone has enough RAM based on user-agent alone.

## 16. UX specification

### 16.1 Home

- Continue listening card.
- Recently played local/podcast items.
- Recently downloaded items.
- Quick actions: Open YouTube, Add audio, Paste download URL.
- Clear separation between YouTube content and independent Music sources.

### 16.2 Music

- Search in library/podcast catalog.
- Track rows with artwork, title, artist, duration.
- Add to queue, play next, remove.
- Mini-player stays visible during navigation.
- Now Playing: artwork, title/artist, scrubber, elapsed/remaining, play/pause, previous/next, repeat, shuffle, queue.
- Lock screen metadata and controls when supported.
- Sleep timer.

### 16.3 YouTube

- Search field and search results.
- Watch page with official visible player.
- Clear external handoff to YouTube app/site if embedded playback is unavailable.
- No Add to Music, audio-only toggle, background mode, or Download control for YouTube.

### 16.4 Downloads

- Paste/share URL.
- Source identification and policy/capability result.
- Format selection and estimated size where available.
- Queue list with progress, speed, ETA when available.
- Pause/resume/cancel/retry.
- Completed file: Play (for supported app-owned media), Save to device, Delete.
- Explicit states for “stored in app” vs “saved to device”.
- Provider-specific warnings and clear errors (`CORS_BLOCKED`, `EXTRACTOR_UNAVAILABLE`, etc.).

### 16.5 Storage settings

- Estimated usage/quota.
- Downloaded app storage.
- Temporary fragments.
- Clean-up controls.
- Persistent storage status.
- Export/download backup where practical.

## 17. Implementation roadmap

Each phase should be merged only when its acceptance criteria pass. Do not begin by integrating every extractor and codec at once.

### Phase 0 — Technical spikes and policy gate

Tasks:

- Confirm final project name and app identity.
- Create a new Next.js App Router TypeScript project.
- Test Android Chrome installed PWA behavior for HTMLAudioElement + Media Session.
- Test OPFS streaming writes and quota estimate on at least two Android devices.
- Test `yt-dlp-wasm` initialization and feature detection for JSPI.
- Review yt-dlp-wasm AGPL/Unlicense obligations before deciding whether it can ship.
- Verify YouTube Data API key restrictions and official IFrame playback.
- Define initial provider allowlist and policy status.

Acceptance:

- A direct legal MP3 can play in installed PWA, switch apps, lock screen, and respond to supported lock-screen controls.
- An OPFS test file can be written chunk-by-chunk, read after reload, and deleted.
- YouTube IFrame player renders; no YouTube content enters the Music or Downloader source pipeline.
- A clear technical/legal go/no-go exists for yt-dlp-wasm.

### Phase 1 — PWA foundation and app shell

Tasks:

- Implement responsive shell, routes, bottom navigation and dark/light theme.
- Add `app/manifest.ts`, icons, standalone display and HTTPS deployment.
- Add Serwist/custom service worker with app-shell precache and explicit runtime caching.
- Add offline fallback and update-available UX.
- Add Dexie database and migrations.
- Add storage usage panel and error boundaries.

Acceptance:

- Installable on Android Chrome.
- App shell opens offline after first successful load.
- No media stream, signed URL or private response is cached by service worker.
- Existing database data survives app update and schema migration tests.

### Phase 2 — Music playback engine

Tasks:

- Implement persistent AudioPlaybackService and audio element in root client provider.
- Implement queue, repeat, shuffle, seek, volume and state persistence.
- Integrate Media Session metadata and action handlers with feature detection.
- Add local file import and OPFS file playback.
- Add direct permitted audio URL and RSS enclosure playback.
- Add sleep timer and recovery UX.

Acceptance:

- Navigation does not interrupt playback.
- Track changes update lock-screen metadata.
- Supported media controls operate correctly.
- Playback position and queue recover after reload.
- Android screen-off/background tests pass on target devices; unsupported behavior is shown honestly.

### Phase 3 — YouTube module

Tasks:

- Integrate official YouTube IFrame Player API.
- Implement search through YouTube Data API v3 or a controlled BFF.
- Restrict API key and implement quota/error handling.
- Add search/watch/channel/playlist views.
- Add `YouTubePolicyGuard` and tests preventing downloader/music handoff.

Acceptance:

- YouTube video plays only in official visible embedded player or external YouTube app/site.
- No YouTube stream URL is created, stored, or passed to Music/Downloader.
- No background/audio-only/download control appears in YouTube UI.

### Phase 4 — Direct downloader and OPFS transfer manager

Tasks:

- Implement provider registry and policy checks.
- Implement direct HTTP provider with HEAD/range/content inspection.
- Implement OPFS streaming writer and persisted job state.
- Implement resume validation using ETag/Last-Modified and `Content-Range`.
- Add queue, cancel, retry and export-to-device flow.
- Add quota warning, cleanup and partial-file recovery.

Acceptance:

- Large direct file writes do not require buffering the entire payload in RAM.
- Resume does not corrupt files when server supports byte ranges.
- If Range is unsupported/validator changes, job restarts safely.
- A process termination/reopen restores partial jobs as resumable, not falsely completed.

### Phase 5 — Podcast/RSS, HLS and DASH providers

Tasks:

- Implement RSS parser and enclosure provider.
- Add HLS VOD playback and download for compatible non-DRM sources.
- Add segment job persistence/resume.
- Introduce optional DASH only after HLS/direct pipeline is stable.
- Add optional remux/mux operation tests.

Acceptance:

- Supported HLS VOD can be inspected and downloaded segment-by-segment.
- Non-DRM restriction is enforced.
- Segment downloads resume without duplicates or corrupt output.
- Media playback remains independent from download processing.

### Phase 6 — yt-dlp-wasm extractor integration

Tasks:

- Add dedicated worker RPC and lazy initialization.
- Pin a tested package/version and vendor/runtime asset strategy.
- Implement format normalization and provider policy checks.
- Implement JSPI feature detection and explanatory fallback.
- Integrate owner-controlled proxy only where needed and safe.
- Test a representative allowlisted set of third-party sites with permission to download.
- Document memory limits and unsupported providers.

Acceptance:

- Worker init, extraction, progress, cancel and terminate paths are tested.
- WASM assets do not appear in the initial route bundle.
- Large files are not silently accumulated in JS memory.
- Every source is checked against provider policy before download.
- License/compliance sign-off is complete before production distribution.

### Phase 7 — Optional backend, sync and production hardening

Tasks:

- Add login only if cloud sync is required.
- Add MongoDB Atlas metadata sync; never sync media bytes.
- Add optional protected remote helper as a separately deployed service.
- Add rate limits, SSRF checks, redirect validation and secret redaction.
- Add analytics/error reporting with privacy safeguards.
- Add dependency/license/SBOM checks.

Acceptance:

- Local-only use continues to work if the backend is unavailable.
- No remote helper endpoint acts as an open proxy.
- User data and provider settings synchronize without uploading media files or secrets.
- Deployment and rollback procedures are documented.

## 18. Testing strategy

### 18.1 Unit tests

- URL parser and host normalization.
- Provider matching and policy registry.
- YouTube deny rule in downloader.
- Format normalization.
- Download state transitions.
- Range/validator resume decisions.
- Filename sanitization.
- Dexie migrations.
- Media Session metadata/action mapping.
- Cleanup/OPFS job reconciliation.

### 18.2 Browser integration tests

- OPFS writer writes, closes, reads and deletes.
- Quota failure and storage unavailable fallback.
- Direct HTTP server with/without byte ranges.
- Changed ETag on resume.
- HLS segment manifest and partial failure.
- Audio source switching and queue events.
- Service worker update lifecycle.

### 18.3 Android manual test matrix

Test at minimum on current Android Chrome stable and at least one additional Android device/browser where practical:

1. Installed PWA cold launch.
2. Play direct audio, navigate to another route.
3. Switch to another app.
4. Lock/unlock screen.
5. Use lock-screen play/pause/next/previous.
6. Connect/disconnect Bluetooth headset.
7. Receive a phone call/audio interruption.
8. Background while downloading a large file.
9. Kill the PWA process and reopen; verify partial job state.
10. Low-storage condition and `QuotaExceededError`.
11. Offline launch and play completed OPFS file.
12. Update service worker while a track is playing; ensure no unexpected interruption.

Do not use automated desktop Playwright passing as proof of Android background audio support.

### 18.4 Performance budgets (initial targets, validate in Phase 0)

- Initial route bundle must not include Pyodide, yt-dlp-wasm, FFmpeg WASM, hls.js or dash.js unless the route needs them.
- Keep initial app shell lightweight; measure with a production build.
- One active download by default on Android.
- One active app-owned audio session.
- No unbounded arrays of media chunks in main-thread memory.
- All workers have explicit lifecycle cleanup.

## 19. Definition of Done for V1

V1 is ready when:

- Android installable PWA app shell, navigation and offline shell are stable.
- Music plays local, OPFS, direct permitted audio and supported podcast enclosures.
- Background audio and lock-screen controls work on the defined Android Chrome test devices, with graceful capability fallback.
- YouTube viewing uses official embedded player only and is isolated from Music/Downloader.
- Direct downloads stream to OPFS with resume and explicit export.
- Download queue survives reload/process termination as resumable jobs where possible.
- Provider policy checks block prohibited/unknown operations by default.
- Storage UI explains app storage versus saved-to-device files.
- No media processing or large downloads depend on Vercel Function runtime.
- Automated tests and Android manual acceptance checklist pass.

## 20. Decisions intentionally deferred

Do not implement these until V1 proves stable:

- DRM support or any DRM circumvention.
- YouTube audio extraction, background playback or download.
- Automatic arbitrary website scraping without a policy/provider review.
- Multiple simultaneous FFmpeg WASM transcodes on mobile.
- Cloud storage of downloaded media.
- Desktop local yt-dlp agent as a primary Android fallback.
- Native Android wrapper. Consider Capacitor or a native shell only if PWA limitations become a blocker for background tasks, filesystem access, notifications, or audio behavior.
- User accounts and MongoDB sync before the local-first UX is validated.

---

## 21. Reference repositories and documentation

### Reference repositories

- `yt-dlp-nodejs` (Node wrapper around native yt-dlp executable): <https://github.com/iqbal-rashed/ytdlp-nodejs>
- `yt-dlp-wasm` (yt-dlp in Pyodide/WASM for browser and Node): <https://github.com/Project516/yt-dlp-wasm>
- `siphon` (browser direct downloader, OPFS writer, CORS/proxy split): <https://github.com/maxgfr/siphon>
- `YouTube.js` (JavaScript client for YouTube InnerTube; research reference only, not used to bypass official playback policy): <https://github.com/LuanRT/YouTube.js>

### Official and primary documentation

- Next.js PWA guide: <https://nextjs.org/docs/app/guides/progressive-web-apps>
- Next.js manifest metadata: <https://nextjs.org/docs/app/api-reference/file-conventions/metadata/manifest>
- Serwist Next.js integration: <https://serwist.pages.dev/docs/next/config>
- MDN Media Session API: <https://developer.mozilla.org/en-US/docs/Web/API/MediaSession>
- MDN Media Capabilities API: <https://developer.mozilla.org/en-US/docs/Web/API/Media_Capabilities_API>
- MDN Origin Private File System: <https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system>
- MDN Storage quotas and eviction: <https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria>
- hls.js: <https://github.com/video-dev/hls.js>
- dash.js: <https://github.com/Dash-Industry-Forum/dash.js>
- YouTube API Developer Policies: <https://developers.google.com/youtube/terms/developer-policies>
- YouTube Data API: <https://developers.google.com/youtube/data>
- Vercel Function limits: <https://vercel.com/docs/functions/limitations>

---

## 22. Instructions for the AI coding agent

1. Read this complete specification before editing or generating code.
2. Start with Phase 0. Do not skip the Android PWA audio/OPFS proof of concept or the yt-dlp-wasm license/compatibility review.
3. Create an implementation plan with tasks, files, tests and acceptance criteria for the current phase only.
4. Implement in small, testable increments. Keep each domain module isolated and follow the import boundaries in Section 11.1.
5. Do not implement prohibited YouTube audio extraction/background/download features. Add automated tests that prove the YouTube provider is blocked from the generic downloader.
6. Do not treat CORS proxying as permission to access a source. Enforce provider policy before network access.
7. Do not put media files, Pyodide or FFmpeg into Vercel Functions. Do not add a generic public proxy.
8. Keep media downloads local-first and stream data to OPFS. Do not accumulate large files in RAM.
9. Use feature detection, not user-agent assumptions, for browser APIs.
10. Run type-check, lint, unit tests, integration tests and production build after each phase. Provide a concise implementation report listing changed files, tests run, known limitations and remaining tasks.
11. Before adding dependencies, verify current maintenance status, browser support, license and bundle impact.
12. Do not claim background audio, background download, offline playback, or resume behavior works until it passes the specified Android device tests.
