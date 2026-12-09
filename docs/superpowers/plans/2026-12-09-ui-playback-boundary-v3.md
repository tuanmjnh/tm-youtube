# Implementation Plan — UI/Playback Boundary v3 (review v3, P0–P2)

**Source:** `docs/TM-Youtube-UI-Playback-Review-v3.md`
**Decisions:** follow the review (block YouTube in the generic downloader, remove the Music YouTube tab and its save-audio action, correct ADR 002); move the dashboard to `/workspace` and make `/` the YouTube feed; no Playwright (unit tests only).
**Working dir:** `D:\Applications\tm-youtube`, branch `main`.

## Task 1 — Block YouTube hosts in the generic downloader policy

RED: `tests/downloader-policies.test.ts`
- Flip the "allows YouTube watch pages" test to assert `allowed === false`, `status === 'blocked'`, `code === 'YOUTUBE_OFFICIAL_PLAYER_ONLY'`.
- Add the same assertion for `https://youtu.be/…`, `https://m.youtube.com/…`, `https://music.youtube.com/…`, `https://gaming.youtube.com/…`.
- Add: `inspectMediaSource('https://youtu.be/aqz-KE-bpKQ', signal, async () => true)` returns zero formats and `policy.code === 'YOUTUBE_OFFICIAL_PLAYER_ONLY'` (policy gate wins before provider dispatch).
- Keep non-YouTube page URLs allowed (existing test at the end of the file).

GREEN: `modules/downloader/policies/policyRegistry.ts`
- Import `isYouTubeHost` from `../../youtube/policies/youtubePolicyGuard`.
- After the private/loopback check, return the blocked evaluation shown above. Do not change `YtDlpProvider.match()`: the single trust boundary stays the policy gate.

Also: `storage/db/mediaDb.ts` — rename the seeded `yt-dlp` provider display name to `yt-dlp Extractor (supported sites)` in both the seed array and the legacy migration row (the UI must not advertise YouTube extraction).

Verify: `pnpm typecheck && pnpm lint && pnpm test` → commit.

## Task 2 — Remove YouTube extraction from the YouTube/Music flows

RED (no new unit test: deleting a component with no remaining importers is enforced by `pnpm typecheck`/`lint`):
- Delete `components/shared/youtube/youtube-music-search.tsx` (its only importer is `/music`).
- `app/music/page.tsx`: drop the `Tabs` import + markup, `YouTubeMusicSearch`, `initialTab`/`initialVideoId`/`tab` state and `setTab`; keep the `isYouTubeUrl` rejection in the add-audio dialog. The page is now single-mode, so the `Suspense` wrapper can stay (harmless) or a plain component can replace it — keep `Suspense` only if `useSearchParams` is still read; it is not, so unwrap.

Wait: `useSearchParams` is only used for tab/videoId. After removal, delete the import and the `Suspense` wrapper.

GREEN: `app/youtube/watch/[videoId]/page.tsx`
- Replace the `router.push('/music?tab=youtube&videoId=…')` button with `<Button asChild variant="outline"><a href={youtubeMusicExternalUrl(safeVideoId)} target="_blank" rel="noopener noreferrer">` and label `t.youtube.openOnYoutubeMusic` (already exists).

GREEN: `lib/i18n.ts` — delete now-unused keys from the interface and both locales:
`youtube.openInMusic`; `music.tabYoutube`, `music.youtubeSearchTitle`, `music.youtubeSearchDesc`, `music.youtubeSearchPlaceholder`, `music.saveAudio`, `music.saveAudioQueued`, `music.saveAudioUnavailable`. Keep `library.tabYoutube` (saved links) and `youtube.openOnYoutubeMusic`.

Verify: `pnpm typecheck && pnpm lint && pnpm test` → commit.

## Task 3 — Correct ADR 002

Rewrite `docs/decisions/002-youtube-audio-extraction-tradeoff.md`:
- ADR is a YouTube API Client (Data API + IFrame Player), so the Developer Policies apply; delete the personal-use exemption paragraph.
- Decision: YouTube = discovery/viewing through the official player; music listening leaves to `https://music.youtube.com/watch?v=…`; no extraction, audio/video separation, offline copies, or hidden/background player for YouTube resources.
- `policyRegistry.ts` blocks the YouTube host family (Task 1) and `tests/downloader-policies.test.ts` asserts that.
- Existing local files/OPFS content are preserved; no automatic cleanup.
- Note it supersedes ADR 001's permissive point again and that yt-dlp stays for permitted non-YouTube sources.

Docs only; no test. Commit.

## Task 4 — Made for Kids status

RED: `tests/youtube-api.test.ts` + new `tests/youtube-embed-url.test.ts`
- Export `mapVideoResource` from `modules/youtube/services/youtubeApi.ts` and assert it maps `status: { madeForKids: true }` → `madeForKids === true` and absent → `undefined`.
- `youtubeEmbedUrl('abc', { madeForKids: false })` → `https://www.youtube.com/embed/abc?rel=0&modestbranding=1`; `{ madeForKids: true }` → `https://www.youtube-nocookie.com/embed/abc?rel=0&modestbranding=1`.

GREEN:
- `modules/youtube/domain/types.ts`: `madeForKids?: boolean` on `YouTubeVideoItem`.
- `youtubeApi.ts`: `status?: { embeddable?: boolean; madeForKids?: boolean }`, map it; export `mapVideoResource`.
- `modules/youtube/utils/youtubeFormat.ts`: `youtubeEmbedUrl(videoId, opts)` as above.
- Watch page: use `youtubeEmbedUrl(...)`; when `video?.madeForKids`, render the nocookie embed, skip watch-history recording, and show a short `t.youtube.madeForKidsNotice` line. Add that key to both locales.

Verify: `pnpm typecheck && pnpm lint && pnpm test` → commit.

## Task 5 — Player viewport ≥ 200 × 200

`app/youtube/watch/[videoId]/page.tsx`: wrapper gains `min-h-[200px] min-w-[200px]` alongside `aspect-video w-full`. On a 360 px phone that yields a 328 × 200 player (aspect ratio is letterboxed by the black background). CSS-only; no automated test — manual check at 360 px.

Commit (can be folded into Task 4's commit if the watch page is already touched; keep separate for review clarity).

## Task 6 — Local YouTube watch history

RED: `tests/youtube-watch-history.test.ts` (needs `fake-indexeddb` as a devDependency; import `fake-indexeddb/auto` first).
- `recordYouTubeWatch('a')` then `recordYouTubeWatch('b')` then `recordYouTubeWatch('a')` → `getYouTubeWatchHistory(10)` returns `['a','b']` with `a.lastWatchedAt > b.lastWatchedAt`.
- Ignores ids that fail `/^[a-zA-Z0-9_-]{4,64}$/`.
- `clearYouTubeWatchHistory()` empties the table.

GREEN:
- `storage/db/mediaDb.ts`: `YouTubeWatchHistoryRecord { videoId: string; lastWatchedAt: number; lastPositionSeconds?: number }`, table `youtubeWatchHistory!: Table<…, string>`, `version(4).stores({ youtubeWatchHistory: 'videoId, lastWatchedAt' })`.
- `modules/youtube/services/youtubeWatchHistory.ts`: `recordYouTubeWatch(videoId)`, `getYouTubeWatchHistory(limit = 8)`, `clearYouTubeWatchHistory()`. `put` on the `videoId` primary key, so re-watching only bumps the timestamp.
- Watch page: `React.useEffect` → `recordYouTubeWatch(safeVideoId)` unless `video?.madeForKids`.

Verify: `pnpm typecheck && pnpm lint && pnpm test` → commit.

## Task 7 — Home YouTube-first, dashboard to `/workspace`

1. `app/workspace/page.tsx` = current `app/page.tsx` moved verbatim (dashboard unchanged).
2. Extract the discovery body of `app/youtube/page.tsx` into `components/shared/youtube/youtube-discovery.tsx` exporting `YouTubeDiscovery({ leading }: { leading?: React.ReactNode })`; render `leading` between the category chips and the results heading. Keep the Suspense boundary inside that component.
3. `app/youtube/page.tsx` becomes `<YouTubeDiscovery />` (thin page).
4. `app/page.tsx` becomes:
   - `<YouTubeDiscovery leading={<ContinueWatchingShelf />} />`
   - `<SavedYouTubeShelf />` below it (reads `db.youtubeBookmarks.limit(6)`, reuses `YouTubeVideoRow`), hidden when empty.
5. `components/shared/youtube/continue-watching-shelf.tsx`: reads `getYouTubeWatchHistory(6)` (mounted client-side), fetches each id via `/api/youtube/video/:id` with one `useQueries` batch, renders `YouTubeVideoRow` in a horizontal shelf; hidden when there is no history. Label it as local history (`t.home.continueWatching` + `t.home.continueWatchingDesc`).
6. `components/app-shell/app-shell.tsx`: `secondaryNav` gains `{ href: '/workspace', label: t.nav.workspace, icon: LayoutGrid }`; primary `/youtube` label becomes `t.nav.explore`.
7. `lib/i18n.ts`: add `nav.explore` (`Explore` / `Khám phá`), `home.continueWatchingDesc`, `home.savedLinks`; keep the existing `home.*` dashboard keys (used by `/workspace`).
8. Discovery `handleSubmit`: YouTube URL/video ID → watch page; other `http(s)` URLs → `/downloads?url=…`; plain text → `/youtube?q=…`.

Acceptance: opening a video and returning to `/` shows it in Continue Watching; `/workspace` still shows the old dashboard.

Verify: `pnpm typecheck && pnpm lint && pnpm test` → commit.

## Final verification
`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`; `pnpm run sync:ytdlp -- --strict`. Manual: `/` at 360 px, `/youtube` search, watch page embed, `/music` has no YouTube tab, `/downloads` rejects a YouTube URL.

### Result (2026-12-09)

- `pnpm typecheck` 0, `pnpm lint` 0, `pnpm test` 14 files / 58 tests pass, `pnpm run sync:ytdlp -- --strict` pass.
- `pnpm build`: compiles successfully; the standalone asset copy fails on this Windows machine only (`EPERM` creating symlinks in `.next/standalone`, needs Developer Mode/admin). CI on Linux performs the real build.
- Manual (real Chrome, dev server, 360 x 800): `/` renders discovery + Saved links, Continue Watching appears after opening a video (localStorage), watch page player is 328 x 200 with no horizontal overflow, `/music` has no YouTube tab, `/downloads?url=<youtube>` shows the policy block, home search routes YouTube links to the watch page, other `http(s)` URLs to `/downloads?url=…`, plain text to `/youtube?q=…`.
- Test gap: no Playwright suite (deliberate). Component behaviour (shelves, iframe embed, routing) is covered only by the manual pass above plus unit tests for policy, ID validation and embed URLs.
