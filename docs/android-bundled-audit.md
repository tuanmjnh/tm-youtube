# Android Bundled Target — Phase 0 Audit

**Date:** 2026-12-12
**Branch:** `main`
**Related plan:** [`TM-Youtube-Android-Bundled-App-Implementation-Plan-v1.md`](./TM-Youtube-Android-Bundled-App-Implementation-Plan-v1.md)

This note records what the current source does, what the static Android bundle contains, and which features still need a separate adapter. It is not a claim that the whole plan is finished.

## 1. Route inventory and static result

`next build` with `output: "export"` produced these routes from the staged workspace:

| Route | Static export | Notes |
|---|---|---|
| `/` | yes | YouTube surface, query-driven (`/?v=<id>`) |
| `/downloads` | yes | Uses `useSearchParams` inside `Suspense` |
| `/library` | yes | |
| `/settings` | yes | |
| `/settings/providers` | yes | Cookie vault card is replaced by the native notice inside the APK |
| `/settings/storage` | yes | |
| `/share/ingest` | yes | PWA share target |
| `/workspace` | yes | |
| `/manifest.webmanifest` | yes | Needed `export const dynamic = "force-static"` in `app/manifest.ts` |
| `/_not-found` | yes | |

Excluded from the staged workspace:

- `app/api/**` — Route Handlers need a Node server.
- `app/youtube/watch/**` — dynamic `[videoId]` route. Watch is `/?v=<id>` in the current app.

## 2. Endpoint inventory

The UI still calls these same-origin routes. They do **not** exist in the static bundle:

| Route | Caller | Behaviour inside the APK today |
|---|---|---|
| `/api/youtube/home` | `components/shared/youtube/youtube-home-shelves.tsx` | Request fails; the UI shows its curated/empty state |
| `/api/youtube/search` | `components/shared/youtube/youtube-discovery.tsx` | Request fails |
| `/api/youtube/video/[videoId]` | `components/shared/youtube/youtube-theater.tsx` | Request fails; the official iframe still plays |
| `/api/youtube/categories` | `youtube-discovery.tsx` | Request fails |
| `/api/youtube/suggest` | `youtube-search-autocomplete.tsx` | Local suggestions only |
| `/api/ytdlp-proxy` | `modules/downloader/extractors/ytDlpClient.ts` | Extraction unavailable until a proxy URL is configured |
| `/api/downloader/inspect`, `/api/downloader/fetch` | `transferManager.ts`, `ytDlpProvider.ts` | Node-only fallback, unavailable |

Consequence: the bundled shell, local library, local playback and settings work offline. YouTube metadata, search and the server-side downloader do **not** work inside the APK until Phase 2 adds typed API adapters.

## 3. What this change implements

- `scripts/build-android-static.mjs`: staged static export, validation, atomic copy into `android/app/src/main/assets/www`, bundle manifest and size report.
- `WebViewAssetLoader` host (`web/BundledWebAssets.kt`) on `https://appassets.androidplatform.net`, with static-export path mapping, MIME types and a bundled 404 fallback.
- `OriginPolicy` bundled mode: only the asset origin is trusted; every other origin opens in the browser.
- `TM_ANDROID_WEB_MODE` Gradle property (`bundled` by default, `remote` for debug).
- Gradle fails with an actionable message when the bundle is missing.
- Service worker registration is skipped inside the APK.
- CI builds the frontend bundle before Gradle, and uploads a size report.

## 4. Still open (Phases 2, 5–7)

- Typed API adapter for YouTube Data API / a configured independent API origin.
- Android Firebase/Google auth adapter (the `/__/auth/*` rewrite does not exist in the APK).
- Backup/export from the PWA origin and import through SAF (browser storage is origin-scoped and will not appear in the APK automatically).
- OPFS/WASM capability report on real Android System WebView versions.
- Device QA per plan §13.4, including the network-independence proof.
