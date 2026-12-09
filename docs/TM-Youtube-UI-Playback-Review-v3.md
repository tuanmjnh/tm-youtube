# TM-Youtube — UI/UX & Playback Architecture Review v3

**Review date:** 2026-12-09  
**Repository:** `tuanmjnh/tm-youtube`  
**Branch:** `main`  
**Reviewed HEAD:** `5f780eb43d61cae199ffe9e0797dd39e42be3da6`  
**Product direction:** Android-first media PWA; YouTube discovery/viewing kept separate from the independent Music player and general Downloader.

---

## 1. Executive assessment

The repository is in a better engineering state than the previous review: the latest GitHub Actions run for the reviewed HEAD completed successfully, including vendored WASM verification, TypeScript typecheck, ESLint, unit tests and production build.

However, **the product experience is not yet aligned with the requested behavior**. The main gaps are not simply CSS or visual polish; they are information architecture and playback-boundary problems:

1. `/` is still a media-workspace dashboard rather than a YouTube-first home page.
2. There is no local YouTube watch-history model. The home screen currently loads recent local tracks, download jobs, YouTube bookmarks and storage usage.
3. The Music page contains a YouTube search tab. This mixes YouTube content into the independent Music experience and contradicts the UI design specification already committed in the repository.
4. The YouTube search result's play action opens the embedded video page. The download icon performs an extraction/download into OPFS. Neither action is direct audio-only playback.
5. The global audio player explicitly rejects YouTube URLs. It is designed for local files, OPFS files, direct audio URLs and podcast sources.
6. The latest ADR claims that private/personal use means YouTube API policy obligations do not apply. That assumption is not supported by YouTube's published Developer Policies. The policies apply to API Clients, and explicitly prohibit separating audio/video components, offering downloads/offline copies, and background playback of YouTube content through an API Client.

**Recommendation:** do not continue trying to turn YouTube into a raw audio-stream provider inside TM-Youtube. Keep YouTube playback with the official YouTube player and provide a clearly labelled **Open in YouTube Music** action for music. Keep the persistent in-app audio player for user-owned/licensed files, publisher-provided audio, podcasts and other permitted direct media.

This distinction is also the most stable technical architecture: no dependency on short-lived extracted media URLs, no custom YouTube stream proxy, and no attempt to make a hidden YouTube player behave like a native audio service.

---

## 2. What was reviewed

Primary files inspected on `main`:

- `app/page.tsx`
- `app/youtube/page.tsx`
- `app/youtube/watch/[videoId]/page.tsx`
- `app/music/page.tsx`
- `components/app-shell/app-shell.tsx`
- `components/shared/youtube/youtube-video-card.tsx`
- `components/shared/youtube/youtube-music-search.tsx`
- `components/media/global-audio-player.tsx`
- `modules/music/playback/audioPlaybackService.ts`
- `modules/youtube/services/youtubeApi.ts`
- `modules/youtube/policies/youtubePolicyGuard.ts`
- `storage/db/mediaDb.ts`
- `docs/decisions/002-youtube-audio-extraction-tradeoff.md`
- `public/assets/aistudio/TM-Media-PWA-UI-Design-System-v1_1441b774.md`

This is a source-code and repository review. I did not have a running deployment URL or Android device/browser session in this review, so I am not claiming to have completed a visual screenshot audit or real-device playback test.

### Current CI status

The GitHub Actions run associated with the reviewed HEAD completed successfully:

- Verify vendored WASM runtime — passed
- TypeScript typecheck — passed
- ESLint — passed
- Unit tests — passed
- Production build — passed
- Cloudflare / Netlify / Vercel deployment jobs — skipped by workflow conditions

This confirms that the checked-in code compiles and the current unit-test suite passes. It does **not** prove that the app has been visually validated at mobile widths, that the browser WASM engine works on real Android devices, or that YouTube playback behaves correctly through route changes. The repository's UI spec asks for Playwright responsive tests, but the reviewed `package.json` and `tests/` tree do not show an implemented Playwright end-to-end suite.

---

## 3. Current implementation versus requested experience

| Area | Current implementation | Assessment |
|---|---|---|
| Main home page | Dashboard with quick URL/search launcher, Continue Listening, recent local tracks, recent downloads, bookmarks and storage | Does not meet the requested YouTube-first home experience |
| YouTube home/discovery | `/youtube` loads `videos.list chart=mostPopular`, category chips and search results | Useful discovery page, but not a personalized YouTube Home feed |
| Watch history | `HistoryRecord` stores audio `trackId`, title, artist and played time; no `videoId` or YouTube watch-history table | Recent YouTube watching cannot currently be rendered from app data |
| YouTube watch | Dedicated route with official YouTube iframe, metadata and related videos | Correct direction for official YouTube viewing |
| Music | Local library and playlists, plus a `YouTube` tab with YouTube search | Mixed product boundaries; conflicts with the committed design spec |
| YouTube “play” in Music search | Navigates to the YouTube watch page | Starts the official video player, not audio-only playback |
| YouTube “save audio” | Calls the extractor, chooses an audio-only format and downloads into OPFS | A download workflow, not direct audio streaming |
| Global audio player | Singleton HTMLAudioElement, OPFS/local/direct audio and Media Session controls; rejects YouTube URLs | Good foundation for independent audio, but intentionally not a YouTube player |
| Open in YouTube Music | Added as an external URL in the Music search results | Correct direction, but the action is visually secondary and icon-only |
| WASM / server downloader | Client-first worker with server fallback and current CI checks | Improved, but separate from the YouTube playback requirement |

### 3.1 Home page is still a dashboard

`app/page.tsx` loads:

- four recent local tracks from `db.tracks`;
- four recent download jobs;
- four YouTube bookmarks;
- local storage usage.

It does not load recent YouTube views. The quick input sends plain text to `/youtube?q=...`, but there is no YouTube-first feed or recent-watch section at `/`.

The existing `/youtube` home feed is backed by `videos.list` with `chart=mostPopular`. It should therefore be labelled as a regional popular/discovery feed, not presented as a personalized “For You” feed. The current API-key-only approach does not give the app the user's personal YouTube watch history or subscriptions.

### 3.2 Music page has a misleading YouTube path

`app/music/page.tsx` has `Library` and `YouTube` tabs. The `YouTubeMusicSearch` component includes:

- a play button that routes to `/youtube/watch/:videoId`;
- a download icon that invokes `SaveAudioButton` and stores a downloaded audio file in OPFS;
- an icon-only external link to `music.youtube.com`.

The watch page's **Open as music** action routes to `/music?tab=youtube&videoId=...`. That route highlights the video in the YouTube search tab; it does not start a track in the independent Music player. This is a naming/interaction mismatch and should be replaced by a direct, explicit **Open in YouTube Music** action.

### 3.3 The player separation is deliberate in code

`audioPlaybackService.ts` documents that it owns a persistent HTMLAudioElement across route transitions and never consumes YouTube streams. It rejects YouTube URLs in both `loadTrackSource()` and `playTrack()`.

`GlobalAudioPlayer` is mounted by `AppShell`, outside route content. This is the correct pattern for local/authorized audio: it can remain mounted when the user navigates between app routes. The YouTube iframe is inside the watch page component, so navigating away unmounts it. The global local-audio player does not and should not silently take over YouTube content.

---

## 4. Direct YouTube audio-only streaming: product and policy boundary

The requested behavior is: search for a YouTube music video, press Listen, load only its audio stream, and continue listening without loading or displaying the video.

I cannot provide an implementation plan for extracting YouTube's underlying audio URL, separating its audio track, or routing that extracted stream into the app's HTMLAudioElement. That is not merely a missing feature in the current implementation. It conflicts with the published YouTube API Services Developer Policies for an application that uses YouTube Data API / Embedded Player services.

The official policy documents state that API Clients must not:

- download, import, cache or store copies of YouTube audiovisual content without prior written approval;
- make YouTube audiovisual content available for offline playback;
- separate, isolate or modify the audio/video components of YouTube content;
- promote audio or video components separately;
- create or promote a background player whose player is not displayed in the current page, tab or screen.

The policy guide specifically gives offering audio-track downloads/separation and background playback as examples of prohibited behavior. These requirements are not written as a public-release-only exception. The ADR's claim that the obligation does not apply because the tool is personal/private should therefore be removed or corrected.

### 4.1 Supported way to meet the listening goal

For YouTube music, the app should open the corresponding resource in the official YouTube Music experience:

`https://music.youtube.com/watch?v={VIDEO_ID}`

On Android, the system may open the installed YouTube Music app when the link is associated with it; otherwise it opens in the browser. The app should not claim that playback remains inside TM-Youtube or that TM-Youtube controls the external playback session.

YouTube Music officially offers Audio-only mode for music to Premium members. Background play is also a Premium benefit. Audio-only mode for podcasts is available to podcast listeners without Premium, subject to content availability. These are benefits of the official YouTube Music app, not capabilities that TM-Youtube can reproduce by extracting the stream.

### 4.2 What TM-Youtube can play in its own Music player

Keep the persistent player for supported sources where playback rights and source terms permit it:

- user-selected local audio files;
- audio files the user owns or has a valid licence to use;
- direct audio URLs provided by a publisher/content owner;
- RSS podcast enclosures where permitted;
- public non-DRM HLS/DASH streams where the publisher permits playback.

For these sources, continue using the singleton `AudioPlaybackService`, OPFS where appropriate, queue, playlists, sleep timer, Media Session and the global mini-player.

### 4.3 Downloader boundary

The general Downloader can remain provider-based, but it must not advertise or offer YouTube audiovisual extraction through the same API Client. Restrict the YouTube host family in the provider policy registry and restore a regression test that asserts YouTube URLs are blocked from generic download actions. Keep allowed direct-media and other provider-specific workflows separate and rights-aware.

Do not silently convert a completed YouTube extraction into a Music library track. Existing user files should not be deleted automatically; provide a clear migration/cleanup path and preserve user control over local data.

---

## 5. Policy and API compliance findings

### P0 — Correct ADR 002

`docs/decisions/002-youtube-audio-extraction-tradeoff.md` states that personal use means YouTube API Services terms do not apply. This is not supported by the Developer Policies, which govern API Clients using YouTube API Services. Replace the decision with a clear boundary:

- YouTube API + official player = discovery and viewing only.
- No audio extraction, audio/video separation, offline copies or custom background player for YouTube API resources.
- The Music player is independent and accepts only permitted non-YouTube sources.
- Use official YouTube Music links for music listening.

### P0 — Remove the mixed YouTube-to-Music download action

Remove or disable `SaveAudioButton` from `youtube-music-search.tsx` for YouTube resources. Remove YouTube-specific extraction from the YouTube product flow and ensure a direct YouTube URL cannot enter generic Downloader jobs.

Retain the generic yt-dlp/WASM module only for sources and use cases that are permitted by the provider's terms and the rights holder. A generic extractor being technically capable of a source does not establish permission to download that source.

### P0 — Implement Made for Kids status handling

`modules/youtube/services/youtubeApi.ts` currently requests the `status` part and maps `status.embeddable`, but the reviewed `YouTubeVideoResource` type and mapper do not map `status.madeForKids`.

YouTube's Developer Policies require API Clients to look up the Made for Kids status of each embedded video. For each video designated Made for Kids, the client must turn off tracking and ensure player-related data collection complies with applicable law. Add `madeForKids?: boolean` to the API resource/domain mapping, check it before creating an embed, and implement the policy-required tracking/collection behavior. Do not infer this status from a title, category or thumbnail.

### P1 — Validate iframe size at narrow mobile widths

The watch page uses `aspect-video` for the iframe wrapper. On a 360px-wide phone with 16px content padding on each side, the player width is about 328px and a 16:9 player height is about 184.5px. That is below YouTube's minimum embedded-player viewport of 200 × 200px.

Add a narrow-screen layout that guarantees at least 200px width and height for the player viewport. Verify that the player controls remain fully visible. YouTube recommends 480 × 270px for a 16:9 embedded player where space allows.

---

## 6. Recommended product information architecture

The root route should become the entry point to YouTube discovery instead of the current media dashboard.

### 6.1 Navigation

Recommended five primary destinations for the Android-first layout:

1. **Home** — YouTube-style discovery feed and recent viewing.
2. **Explore** — search, categories and regional popular results.
3. **Music** — independent local/authorized audio library and player.
4. **Downloads** — permitted direct-media/provider jobs only.
5. **Library** — saved YouTube links/bookmarks plus local media, clearly separated by type.

The current dashboard can either be moved to a secondary `/workspace` route or reduced to a small status section; it should not be the first screen when the core experience is YouTube discovery.

### 6.2 Home (`/`)

Suggested order:

1. Compact top app bar with logo, search action, theme/settings and profile/settings entry.
2. Search field near the top, with clear handling for text, YouTube URLs and video IDs.
3. Horizontal category chips or filter row.
4. **Continue watching** based on a local app watch-history record.
5. Regional popular/discovery feed, clearly labelled as such.
6. Saved links/bookmarks as a secondary shelf.

For the first implementation, use the following local-only watch-history record:

```ts
interface YouTubeWatchHistoryRecord {
  videoId: string;
  lastWatchedAt: number;
  lastPositionSeconds?: number;
}
```

Store only what is needed for navigation/history. Re-fetch display metadata from the YouTube API when rendering instead of creating a permanent copy of all API metadata. Apply YouTube's data refresh/deletion requirements to any cached API data.

Do not label this local history as the user's full YouTube account watch history. It records only videos opened through TM-Youtube.

### 6.3 Explore / search (`/youtube`)

Keep the current search and category query behavior, but refine the hierarchy:

- search field is the primary control;
- show selected category and query state clearly;
- distinguish `Popular in your region` from `Search results`;
- cards use a predictable thumbnail/title/channel/metadata hierarchy;
- use a clear primary **Watch** action;
- use a text-labelled **Open in YouTube Music** action for music-oriented results;
- move copy/share/bookmark to a menu;
- never display a misleading in-app **Listen** control that actually downloads a file or opens the video player.

### 6.4 Watch (`/youtube/watch/[videoId]`)

- Keep the official YouTube iframe visible and prominent.
- Keep YouTube attribution and metadata clear.
- Keep the player controls unobstructed.
- On mobile, prioritize the player, title/channel and a clear external action.
- Rename the current **Open as music** action to **Open in YouTube Music** and make it an external/system link, not a route to an in-app Music tab.
- Keep related videos below or beside the player, not competing with the primary viewing action.
- Do not move the YouTube player into the independent audio mini-player or hide it on route changes to simulate background playback.

### 6.5 Music (`/music`)

Remove the YouTube search tab. Keep the Music workspace focused on:

- local/imported audio;
- permitted direct audio sources;
- playlists and queue;
- podcast subscriptions and episodes;
- playback history and now-playing controls.

The global player should appear only for supported Music sources. It should not display YouTube video rows or YouTube-derived extracted tracks.

### 6.6 Downloads (`/downloads`)

- Show provider policy and source support before starting a job.
- Block YouTube domains for media extraction/download.
- Keep audio/video format selection for supported non-YouTube sources.
- Make the output type obvious: audio file, video file, playlist/archive, etc.
- On successful audio download from an allowed source, offer **Play in Music** and **Add to playlist**.
- Do not treat a YouTube URL as a supported download source.

---

## 7. Visual redesign recommendations

The current design tokens and general Linear/Flat Glassmorphism direction are suitable foundations. The larger issue is the page hierarchy and interaction semantics, not the absence of another color palette.

Prioritize these changes:

- Make the YouTube feed the first visual focus on Home; do not lead with storage metrics and download status cards.
- Use consistent thumbnail ratios, predictable title wrapping and clear channel metadata.
- Use text labels on important actions such as Watch and Open in YouTube Music. Keep icon-only buttons for secondary actions with tooltips/accessible names.
- Avoid placing a row of tiny icon buttons beside each result on mobile. Use one primary action and a compact overflow menu.
- Increase the emphasis of video thumbnails and titles relative to secondary metadata.
- Keep the global Music mini-player visually distinct from YouTube viewing. Give it its own label and only render it when there is a valid Music track.
- Respect Android safe areas. Test the combined height of the mini-player and bottom navigation so content is not hidden behind either dock.
- Keep light/dark/system theme behavior, but verify contrast for the glass header and floating player in both themes.
- Add loading, empty, error, offline, unavailable/embedding-disabled and narrow-screen states to every major page.

Do not create a redesign consisting only of more gradients, more glass panels or more nested Bento cards. Fix information architecture first, then tune spacing, typography and surfaces.

---

## 8. Implementation roadmap for the coding agent

### Phase 0 — Set boundaries and remove misleading behavior

1. Update ADR 002 to remove the personal-use exemption claim.
2. Block YouTube URLs in the generic Downloader provider policy.
3. Remove the YouTube `SaveAudioButton` extraction action from YouTube search.
4. Replace **Open as music** with a direct **Open in YouTube Music** external link.
5. Remove the YouTube tab from the Music page.
6. Add tests proving that YouTube URLs cannot enter Music playback or generic Downloader jobs.
7. Preserve existing local files and OPFS content. Do not run destructive automatic cleanup.

**Acceptance:** a YouTube result can be watched using the official player or opened in YouTube Music. It cannot be converted into an in-app Music track or generic download job.

### Phase 1 — Make Home YouTube-first

1. Move the current dashboard to `/workspace` or reduce it to secondary status widgets.
2. Rebuild `/` as a discovery feed using existing YouTube cards and category components.
3. Add a local `youtubeWatchHistory` table keyed by `videoId`.
4. Record user-initiated navigation to a YouTube watch page and update `lastWatchedAt`.
5. Show a Continue Watching shelf on Home.
6. Label the existing `chart=mostPopular` response as regional popular/discovery content, not personalized recommendations.
7. Preserve bookmarks and search history without presenting them as full account-level YouTube history.

**Acceptance:** after opening a video and returning Home, the video appears in Continue Watching. It does not appear in the Music queue or global audio player.

### Phase 2 — Fix the official YouTube experience

1. Ensure the embedded player is at least 200 × 200px on narrow phones.
2. Add `status.madeForKids` to the resource type and domain model.
3. Check Made for Kids status before embedding a video.
4. Apply the required tracking and data-collection restrictions for Made for Kids content.
5. Make YouTube action buttons explicit, user-initiated and visually distinct from Music controls.
6. Ensure external YouTube links open through the system/app association where available.

**Acceptance:** player sizing and Made for Kids handling have automated tests; no custom audio/video separation or hidden playback path exists.

### Phase 3 — Polish the independent Music experience

1. Make `/music` exclusively about local and permitted audio sources.
2. Keep the global player mounted across route navigation.
3. Validate object URL lifecycle, OPFS cleanup, queue persistence, Media Session metadata and playback restoration.
4. Make source provenance and rights status visible in track details where useful.
5. Add clear error states for unsupported MIME types, expired direct URLs, CORS failures and unavailable files.

**Acceptance:** playback of local/authorized audio continues across internal route changes and never accepts a YouTube URL.

### Phase 4 — Browser/device verification

Add Playwright end-to-end tests and wire them into GitHub Actions. Minimum test matrix:

- 360 × 800 mobile viewport;
- 390 × 844 mobile viewport;
- 768 × 1024 tablet viewport;
- 1280 × 800 desktop viewport;
- light and dark themes;
- offline/failed API responses;
- YouTube watch page with embed unavailable;
- Music playback through route transitions;
- YouTube Music external-link action;
- generic Downloader rejecting YouTube URLs.

Also run manual Android Chrome/PWA checks for install, app-link handoff, safe-area layout, Media Session for permitted audio and behavior when the browser tab is backgrounded.

---

## 9. Definition of done

The redesign is ready when all of the following are true:

- Home opens directly into YouTube discovery, not a storage/download dashboard.
- Continue Watching is based on TM-Youtube's own local watch history and clearly labelled as local history.
- Explore/search has clear category, query, loading and empty states.
- Watch uses the official visible YouTube player and passes the minimum viewport requirement.
- Every embedded video is checked for Made for Kids status and tracking behavior is handled accordingly.
- **Open in YouTube Music** opens the official experience; no in-app audio stream is claimed.
- Music has no YouTube content tab and uses only permitted audio sources.
- The global audio player persists across app routes for supported Music tracks.
- Generic Downloader blocks YouTube URLs and clearly communicates provider limitations.
- Typecheck, lint, unit tests, production build and Playwright responsive tests pass.
- No button is a placeholder or mislabelled action.

---

## 10. Source references

### Repository sources

- Latest reviewed commit: https://github.com/tuanmjnh/tm-youtube/commit/5f780eb43d61cae199ffe9e0797dd39e42be3da6
- Home page: https://github.com/tuanmjnh/tm-youtube/blob/main/app/page.tsx
- YouTube discovery: https://github.com/tuanmjnh/tm-youtube/blob/main/app/youtube/page.tsx
- Watch page: https://github.com/tuanmjnh/tm-youtube/blob/main/app/youtube/watch/%5BvideoId%5D/page.tsx
- Music page: https://github.com/tuanmjnh/tm-youtube/blob/main/app/music/page.tsx
- YouTube Music search: https://github.com/tuanmjnh/tm-youtube/blob/main/components/shared/youtube/youtube-music-search.tsx
- Global audio player: https://github.com/tuanmjnh/tm-youtube/blob/main/components/media/global-audio-player.tsx
- Audio playback service: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/music/playback/audioPlaybackService.ts
- YouTube API mapper: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/youtube/services/youtubeApi.ts
- Current ADR to correct: https://github.com/tuanmjnh/tm-youtube/blob/main/docs/decisions/002-youtube-audio-extraction-tradeoff.md
- Existing UI design specification: https://github.com/tuanmjnh/tm-youtube/blob/main/public/assets/aistudio/TM-Media-PWA-UI-Design-System-v1_1441b774.md

### Official platform references

- YouTube API Services Developer Policies: https://developers.google.com/youtube/terms/developer-policies/
- Complying with YouTube Developer Policies: https://developers.google.com/youtube/terms/developer-policies-guide
- YouTube IFrame Embedded Player requirements: https://developers.google.com/youtube/player_parameters
- Finding Made for Kids status: https://developers.google.com/youtube/data/guides/made_for_kids_status
- YouTube Data API videos resource (`status.madeForKids`): https://developers.google.com/youtube/data/reference/rest/v3/videos
- YouTube Music Premium benefits (background play and audio-only mode): https://support.google.com/youtubemusic/answer/9266556
- YouTube Music audio-only/video mode on Android: https://support.google.com/youtubemusic/answer/6313574

---

## 11. Final implementation instruction

Treat this review as a corrective product/architecture plan. **Do not implement raw YouTube audio URL extraction, stream proxying, audio-track isolation, or a hidden/background YouTube audio player.** Implement the official YouTube viewing/link-out experience, make Home YouTube-first, and strengthen the independent player for audio sources the user owns or is authorized to play.
