# TM-Youtube — Audio-only Streaming Source Research & AI Implementation Guide

> **Date:** 2026-12-09  
> **Repository reviewed:** https://github.com/tuanmjnh/tm-youtube  
> **Target:** Next.js App Router + React + TypeScript + Android-first PWA  
> **Purpose:** Identify maintained source code for one consistent player experience across YouTube video, permitted audio, and permitted video/HLS sources, while avoiding unnecessary video transfer when an authorized audio-only rendition exists.

---

## 1. Executive decision

Use **Video.js 10** as the first player framework to evaluate for TM-Youtube. It is now the successor direction for the Plyr, Vidstack, and Media Chrome ecosystems, has React support, a YouTube IFrame provider, native Audio/Video providers, and an HLS Audio component that can select the audio rendition of an HLS master playlist.

Recommended source code:

1. **Video.js 10 React** — shared player UI, state/features, React components and provider adapters.  
   https://github.com/videojs/video.js  
   https://videojs.org/docs/framework/react/guides/installation
2. **Video.js YouTubeVideo provider** — official YouTube IFrame Player integration.  
   https://videojs.org/docs/framework/react/reference/components/youtube-video
3. **Video.js HlsAudio** — audio-only playback from a permitted HLS master manifest. It loads the audio rendition rather than the video rendition when the playlist exposes the required audio rendition.  
   https://videojs.org/docs/framework/react/reference/components/hls-audio
4. **HLS.js** — existing project dependency and fallback/reference implementation for permitted HLS media.  
   https://github.com/video-dev/hls.js
5. **Shaka Player** — optional future alternative if DASH/HLS DRM/adaptive-streaming requirements grow. Do not add it in this phase unless a test case needs it.  
   https://github.com/shaka-project/shaka-player

### Important distinction

There is **no supported official YouTube API that gives a third-party API Client a standalone audio URL to place in a custom HTML audio player**. The Video.js YouTube provider still plays through the official YouTube IFrame Player. It does not convert YouTube video into a standalone audio stream.

For YouTube music without loading video, use the official YouTube Music app/service Audio-only mode (for music, Premium is required). TM-Youtube may open the corresponding YouTube Music URL, but must not extract and pipe an undocumented YouTube audio URL into its own player.

For audio-only streaming inside TM-Youtube, use content the user owns, has licensed, or is otherwise authorized to stream from an audio-capable direct URL or HLS/DASH manifest.

---

## 2. YouTube boundary: what is and is not implementable

### Supported path

- Search and metadata via the YouTube Data API, subject to API policy.
- Watch YouTube videos using the official YouTube IFrame Player.
- Use a maintained wrapper/provider such as Video.js `YouTubeVideo` to place the official YouTube player in the same visual player shell used by other media types.
- Use the official YouTube Music destination for music listening and its official Audio-only mode.
- Autoplay may be requested after a clear user action such as clicking a result. The browser or YouTube player can still reject autoplay; the app must handle that state honestly.

### Do not implement in this API Client

- Do not use yt-dlp, youtubei/Innertube, Piped, Invidious, or another unofficial extractor to obtain a standalone YouTube audio URL for this custom player.
- Do not read an extracted YouTube audio URL and feed it into `HTMLAudioElement`, HLS.js, Shaka Player, Video.js `Audio`, or `HlsAudio`.
- Do not cache or store copied YouTube audiovisual content in OPFS for playback.
- Do not make a hidden YouTube player run as an audio-only/background player.
- Do not suppress YouTube controls, branding, advertisements, or standard playback behavior.

The official YouTube API Services Developer Policies prohibit API Clients from downloading/caching/storing copies of YouTube audiovisual content, separating/isolation of audio and video components, promoting audio separately, and creating background playback from a player not displayed in the current page/tab/screen. The policy guide explicitly describes offering MP3s from YouTube video audio as disallowed.

References:
- https://developers.google.com/youtube/terms/developer-policies
- https://developers.google.com/youtube/terms/developer-policies-guide
- https://support.google.com/youtubemusic/answer/9266556?hl=en

This guide is an engineering recommendation, not a legal opinion. Any broader product distribution should receive a policy/legal review.

---

## 3. Candidate source code comparison

| Project | What it is good at | Suitability for TM-Youtube |
|---|---|---|
| **Video.js 10** | React player framework, shared player state/features/skins, YouTube IFrame provider, native audio/video, HLS audio/video adapters | **Primary recommendation.** Best match for unified player UX across allowed source types and official YouTube embeds. |
| **HLS.js** | HLS over Media Source Extensions; VOD/live/low-latency; standard media element | Keep as an existing project technology. Can play permitted HLS sources; not a YouTube extractor. |
| **Shaka Player** | Adaptive DASH/HLS, DRM integrations and audio/video playback | Optional; likely unnecessary while the app's requirements remain basic HLS plus YouTube embeds. |
| **Vidstack** | Previously offered audio/video/HLS/DASH/YouTube providers and shared controls | Do not start a new integration on it: the project now points users to Video.js 10 and receives security fixes only. |
| **Plyr** | Simple HTML5 and YouTube player | Do not choose for new work: its maintainers mark it deprecated in favor of Video.js 10. |

Relevant project documentation:
- Video.js 10: https://github.com/videojs/video.js
- Video.js React install: https://videojs.org/docs/guides/installation/react
- Video.js presets: https://videojs.org/docs/framework/react/guides/presets
- Video.js YouTubeVideo: https://videojs.org/docs/framework/react/reference/components/youtube-video
- Video.js HlsAudio: https://videojs.org/docs/framework/react/reference/components/hls-audio
- Video.js Audio: https://videojs.org/docs/framework/react/reference/components/audio
- HLS.js: https://github.com/video-dev/hls.js
- Shaka Player: https://github.com/shaka-project/shaka-player
- Vidstack migration status: https://github.com/vidstack/player
- Plyr deprecation: https://github.com/sampotts/plyr

---

## 4. The most relevant discovery: Video.js HlsAudio

Video.js documents `HlsAudio` as an **audio-only HLS element**. Its documentation states that it plays just the audio rendition of an HLS stream, including when the input is a mixed audio/video master manifest, when that manifest exposes an audio rendition.

React import:

```tsx
import { HlsAudio } from '@videojs/react/media/hls-audio';

export function AuthorizedAudioStream({ manifestUrl }: { manifestUrl: string }) {
  return (
    <HlsAudio
      src={manifestUrl}
      preload="none"
      controls
      className="w-full"
    />
  );
}
```

The URL above must be an HLS manifest from a source that the user owns or is authorized to stream. This is **not** a way to feed YouTube's private/extracted media URL into a custom player.

The important network behavior is that the player requests the audio rendition/segments rather than video rendition/segments. It does not mean that the client magically splits a single muxed video file into audio without downloading the video. The source packaging must expose the correct audio rendition.

The same source can be opened in a normal HLS video player for watch mode, or in HlsAudio for listen mode, where permitted. This is the technical pattern to reuse for TM-owned or licensed media streams.

---

## 5. Recommended TM-Youtube player architecture

Do not force every media provider into one HTML element. Use one **Unified Player Shell + Playback Coordinator**, with the provider selected by media source type.

```text
UnifiedPlayerShell (one consistent UI and state model)
        |
        +-- PlaybackCoordinator
        |      - current media identity
        |      - play/pause/seek/volume
        |      - loading/buffering/error/ended states
        |      - route-independent ownership
        |      - provider capability flags
        |
        +-- YouTubeProvider
        |      - Video.js YouTubeVideo
        |      - official YouTube IFrame Player only
        |      - remains visibly displayed while playing
        |
        +-- NativeAudioProvider
        |      - Video.js Audio
        |      - direct permitted audio URL / OPFS-owned file
        |
        +-- HlsAudioProvider
        |      - Video.js HlsAudio
        |      - permitted audio rendition in HLS manifest
        |
        +-- NativeVideo/HlsVideoProvider
               - Video.js Video / HLS video
               - local or permitted video URL/manifest
```

### Source-to-provider selection

| Source record | Provider | Expected transfer |
|---|---|---|
| YouTube video ID/URL | `YouTubeVideo` | Official YouTube player handles its normal playback and network requests. Do not claim it is audio-only. |
| YouTube music item | Open official YouTube Music | Official YouTube Music Audio-only mode where supported and entitled. |
| Authorized MP3/M4A/AAC/OGG URL | `Audio` | Audio bytes only. Use browser native streaming and `preload="none"` until play. |
| Authorized HLS master playlist with audio rendition | `HlsAudio` | Audio rendition/segments only. |
| Authorized HLS video manifest | HLS video component | Video playback with adaptive quality. |
| OPFS/local audio file | `Audio` | Local file only; no network transfer after stored locally. |
| OPFS/local video file | `Video` | Local file only. |

### Do not over-normalize provider capabilities

A common store/UI can normalize playback state, but expose capability flags. For example, YouTube's IFrame API does not expose all native `HTMLMediaElement` features; fullscreen, PiP, quality selection and seeking may behave differently. Never render unsupported controls as if they work.

---

## 6. Apply to current repository

The latest reviewed code already has:
- `modules/music/playback/audioPlaybackService.ts` — singleton native audio playback service.
- `modules/video/playback/hlsVideoAdapter.ts` — HLS video adapter.
- `components/media/global-audio-player.tsx` — current global audio UI.
- `app/youtube/watch/[videoId]/page.tsx` — official YouTube iframe page.
- `modules/youtube/services/youtubeLibraryService.ts` — client-side `listenToYouTubeVideo()` using yt-dlp extraction, a full-file download and OPFS persistence.
- `@project516/yt-dlp-wasm` — heavyweight browser extraction engine currently used by the YouTube Listen path.
- `hls.js` already exists in `package.json`.

### Recommended changes

1. **Stop using the YouTube Listen extraction flow in the API Client.** Remove its `yt-dlp` extraction/download/OPFS write path from YouTube cards, or replace the visible action with “Open in YouTube Music”. Keep yt-dlp tooling only for sources/use cases that are explicitly supported and authorized; do not route YouTube URLs into it.
2. **Introduce a typed `MediaSourceRef` domain model** distinguishing `youtube-embed`, `authorized-audio-url`, `authorized-hls-audio`, `authorized-video-url`, `authorized-hls-video`, `opfs-audio`, and `opfs-video`.
3. **Add a provider adapter layer** under `modules/player/providers/` for Video.js YouTube, native audio, HLS audio, native video and HLS video. Do not put extraction/network policy inside the UI component.
4. **Add `UnifiedPlayerShell`** in `components/player/`. Use Video.js skins or a custom skin based on its React controls. Keep the shell mounted in the application shell; the YouTube video iframe must remain visibly displayed when it is the active provider.
5. **Use `preload="none"`** for audio/HLS media until a user starts playback. For YouTube embeds, use the provider's `preload="none"` behavior until a user action, and provide a poster/thumbnail while the iframe is not mounted.
6. **Use one global playback coordinator** to own current item and provider instance lifecycle. Only one source may be audible at a time. On source changes, release the old provider/listeners/object URLs and transition state safely.
7. **Use `HlsAudio` only with authorized HLS manifests** that expose a separate audio rendition. Add an integration fixture with a test manifest that demonstrates no video segments are requested in audio-only mode.
8. **Keep OPFS for actual local files**, not as an intermediate cache for extracted YouTube content.
9. **Handle autoplay honestly:** start only after an explicit user click/tap; catch rejected `play()`/provider promises and show a Play fallback. Do not autoplay a fresh Home feed or silently background YouTube.
10. **Add real browser tests** for network requests, route transitions, provider cleanup, audio-only HLS and Android browser behavior.

### Package evaluation before changing dependencies

Video.js 10 is current and stable, but do not blindly install every plugin. Have the coding agent run the official CLI to print version-matched React/Next.js install choices:

```bash
npx @videojs/cli agents init --framework react --project existing --template next --preset video --media youtube --extensions none
npx @videojs/cli agents init --framework react --project existing --template next --preset audio --media hls-audio --extensions none
npx @videojs/cli agents init --framework react --project existing --template next --preset audio --media html5-audio --extensions none
```

The commands are for **generating installation guidance**, not for silently modifying the project. Review the resulting package list and use pnpm because the repository has a pnpm lock/workspace setup. Pin compatible package versions together. Use dynamic imports/client-only boundaries in Next.js App Router so player code does not execute during SSR.

Video.js official AI quickstart also recommends installing its version-matched agent skill before editing player code:

```bash
npx @videojs/cli agents skills
```

Follow the current CLI output rather than copying package versions from stale snippets.

---

## 7. Audio-only streaming for content TM owns or is licensed to stream

If TM-Youtube later has its own catalog or authorized media files, the pipeline should be:

```text
Original source (owned/licensed)
     |
     +-- packaging/transcoding (server-side)
             |
             +-- video rendition playlist
             +-- audio-only rendition playlist
             +-- master HLS manifest referencing both
                          |
                          +-- Watch -> HLS Video provider
                          +-- Listen -> HlsAudio provider
```

Recommended rules:
- Generate an audio-only rendition during packaging, not at every user request.
- Use adaptive audio bitrates appropriate to the source and product (for example, 64–128 kbps AAC for speech/music where appropriate; preserve higher-quality variants only where licensing and bandwidth budget justify them).
- Keep HLS segment duration and cache headers consistent with the streaming origin.
- Ensure CORS permits the web app origin to fetch the manifest, audio renditions, segments and encryption keys where applicable.
- Implement signed URLs/tokens and expiry at the media origin; do not proxy large media files through a short-lived Next.js/Vercel function.
- Use HTTP Range for progressive MP3/M4A files when the origin supports it.
- Test cellular data use by recording actual network transfer bytes, not only player UI state.

For an existing single MP4 file that has no separated audio rendition or manifest, `HlsAudio` cannot avoid downloading the video portion. The source must be packaged with an audio rendition first. This packaging must happen from an authorized original, not from a YouTube extracted URL.

---

## 8. Why not choose other projects for this exact job?

### yt-dlp

Repository: https://github.com/yt-dlp/yt-dlp

It is a capable general-purpose media extractor/downloader and can select audio formats. It is not an official YouTube playback SDK, not a stable public streaming URL API, and not an appropriate way to implement a compliant custom YouTube audio player in this app. The existing code path also returns a complete byte buffer before persisting and playing, which causes a cold-start delay and extra memory pressure on Android.

### Piped / Invidious / youtubei.js / InnerTube clients

These projects and libraries use unofficial/undocumented YouTube interfaces or third-party infrastructure. They do not create a YouTube-approved custom audio-only playback surface for an API Client. Their availability, instance uptime, anti-bot behavior and response formats can change. Do not make them a production dependency for TM-Youtube's custom player.

### Vidstack / Plyr

Vidstack's repository now points new projects to Video.js 10; Plyr is marked deprecated in favor of Video.js 10. Do not introduce them for a new implementation.

---

## 9. Performance requirements

For authorized media:
- Audio player uses `preload="none"` until the user's play action.
- Do not eagerly instantiate all players in the feed; keep thumbnails/posters as lightweight placeholders.
- Load provider code only when the selected source type requires it.
- For HLS audio, request audio segments only; verify this in Playwright by inspecting network requests.
- Prefer direct origin/CDN delivery over relaying media through the Next.js API route.
- Use metadata prefetch only where it materially improves perceived latency.
- Reuse the mounted provider where source type is unchanged; tear down safely when changing provider type.
- Avoid buffering an entire media file into a `Uint8Array` before playback.
- Surface loading stages accurately: resolving source, attaching player, buffering, playing, paused and failed.

For YouTube:
- Keep the official iframe provider.
- Use click-to-load / `preload="none"` for feed results that are not selected.
- Render the chosen YouTube player visibly in the Now Playing area.
- Do not claim that `preload="none"` is audio-only; it only defers loading until requested.
- Do not provide hidden/background playback.

---

## 10. Acceptance checklist for the AI coding agent

### YouTube
- [ ] Selecting a result loads the official YouTube player in the existing Home player area without navigating to a separate watch route.
- [ ] The player is visible and meets YouTube embedded-player minimum dimensions.
- [ ] The player handles autoplay blocked errors with a clear Play button.
- [ ] No custom YouTube audio extraction, audio-only URL playback, OPFS copy, or hidden background YouTube player is created.
- [ ] A separate button can open the result in YouTube Music.

### Authorized audio
- [ ] Direct MP3/M4A source starts without downloading the entire file first.
- [ ] `preload="none"` results in no media transfer before the user presses Play.
- [ ] HLS audio manifest starts audio playback without requesting video renditions/segments.
- [ ] Seeking works where the source/manifest supports it.
- [ ] Errors from CORS, unsupported codec, expired signed URL and unavailable manifest are shown accurately.

### Unified shell
- [ ] Audio, video, HLS and YouTube use one consistent visual language and normalized app-level state.
- [ ] Provider-specific unsupported controls are hidden or disabled.
- [ ] Switching media stops the prior provider and prevents overlapping audio.
- [ ] Route changes do not destroy an active authorized audio session.
- [ ] YouTube remains within the visible official player and is not transformed into a hidden audio session.

### Testing
- [ ] Typecheck, lint, unit tests and production build pass.
- [ ] Playwright tests cover Android-sized viewport, desktop and tablet.
- [ ] Network tests assert that HLS audio-only playback requests audio rendition/segments and no video segments.
- [ ] Cold-start and warm-start playback timings are recorded.
- [ ] Test on Android Chrome and Safari/iOS where available; confirm native HLS fallback behavior.

---

## 11. Copy-ready instruction for the coding agent

> Review this document and the current `tuanmjnh/tm-youtube` repository before editing. First inspect the current player adapters, AppShell mount point, `audioPlaybackService`, `hlsVideoAdapter`, `youtubeLibraryService`, package manager and existing tests. Evaluate Video.js 10 using its official React installation guide and version-matched CLI. Propose a small dependency plan before implementation.
>
> Implement the Unified Player Shell and Playback Coordinator with separate provider adapters for official YouTube IFrame playback, authorized native audio, authorized HLS audio, native video and authorized HLS video. Use one consistent UI/state contract but do not pretend all providers support identical controls.
>
> Important: do not implement YouTube audio extraction or use yt-dlp, unofficial InnerTube, Piped or Invidious to obtain standalone YouTube audio URLs. Do not cache or store extracted YouTube audiovisual content. YouTube must use the official visible IFrame Player; music should link to the official YouTube Music Audio-only experience. HlsAudio is for authorized HLS manifests that expose an audio rendition, not for YouTube URLs.
>
> For authorized direct audio and HLS audio, use progressive/segment streaming and `preload="none"`; do not download the whole resource into memory before playback. Verify audio-only network transfer using real browser network instrumentation. Preserve the existing Next.js App Router and PWA architecture, make player code client-only, avoid unnecessary server media proxying, and add Playwright regression tests. Do not remove unrelated functionality or claim success until typecheck, lint, tests and production build pass.

---

## 12. Research references

- YouTube Developer Policies: https://developers.google.com/youtube/terms/developer-policies
- YouTube Developer Policies Guide: https://developers.google.com/youtube/terms/developer-policies-guide
- YouTube Music Premium benefits / Audio-only mode: https://support.google.com/youtubemusic/answer/9266556?hl=en
- YouTube IFrame Player API: https://developers.google.com/youtube/iframe_api_reference
- Video.js 10 React install: https://videojs.org/docs/guides/installation/react
- Video.js 10 repository: https://github.com/videojs/video.js
- Video.js React YouTubeVideo: https://videojs.org/docs/framework/react/reference/components/youtube-video
- Video.js React HlsAudio: https://videojs.org/docs/framework/react/reference/components/hls-audio
- Video.js React Audio: https://videojs.org/docs/framework/react/reference/components/audio
- Video.js React presets: https://videojs.org/docs/framework/react/guides/presets
- Video.js media sources: https://videojs.org/docs/framework/react/guides/media-sources
- HLS.js: https://github.com/video-dev/hls.js
- Shaka Player: https://github.com/shaka-project/shaka-player
- Vidstack repository/migration status: https://github.com/vidstack/player
- Plyr deprecation notice: https://github.com/sampotts/plyr
- yt-dlp repository: https://github.com/yt-dlp/yt-dlp
