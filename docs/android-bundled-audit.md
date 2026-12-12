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
| `/api/youtube/home` | `modules/platform/api/youtubeApiClient.ts` | Phase 2 adapter: no request when no API origin is configured; clear notice |
| `/api/youtube/search` | `modules/platform/api/youtubeApiClient.ts` | Same adapter; empty list plus notice when unconfigured |
| `/api/youtube/video/[videoId]` | `youtubeApiClient.ts` | Returns curated fallback; the official iframe still plays |
| `/api/youtube/categories` | `youtubeApiClient.ts` | Empty category list when unconfigured (chips hidden) |
| `/api/youtube/suggest` | `youtubeApiClient.ts` | Local query/recent suggestions only when unconfigured |
| `/api/ytdlp-proxy` | `modules/downloader/extractors/ytDlpClient.ts` | Extraction unavailable until a proxy URL is configured |
| `/api/downloader/inspect`, `/api/feeds/inspect` | `resolveApiUrl()` + configured API origin | Clear "no API service in this build" descriptor when unconfigured |
| `/api/downloader/fetch` | `transferManager.ts` | Node-only download fallback, still same-origin; unavailable in the APK |

Consequence: the bundled shell, local library, local playback and settings work offline. YouTube metadata and search work only when the build sets a non-secret API origin (`TM_API_BASE_URL`). The server-side downloader stays unavailable in the APK.

## 3. What the bundling change implemented

- `scripts/build-android-static.mjs`: staged static export, validation, atomic copy into `android/app/src/main/assets/www`, bundle manifest and size report.
- `WebViewAssetLoader` host (`web/BundledWebAssets.kt`) on `https://appassets.androidplatform.net`, with static-export path mapping, MIME types and a bundled 404 fallback.
- `OriginPolicy` bundled mode: only the asset origin is trusted; every other origin opens in the browser.
- `TM_ANDROID_WEB_MODE` Gradle property (`bundled` by default, `remote` for debug).
- Gradle fails with an actionable message when the bundle is missing.
- Service worker registration is skipped inside the APK.
- CI builds the frontend bundle before Gradle, and uploads a size report.

## 4. Phase 2 — API and runtime ports (done)

- `modules/platform/api/runtimeConfig.ts` picks the API origin: the current origin on the Web/PWA target, the configured origin inside the APK, or `unconfigured` when the APK shell (`appassets.androidplatform.net`) has no configured origin.
- `modules/platform/api/apiClient.ts` builds API URLs and raises typed errors (`NOT_CONFIGURED`, `HTTP_ERROR`, `INVALID_RESPONSE`, `NETWORK`).
- `modules/platform/api/youtubeApiClient.ts` is the typed adapter for categories, home, search, suggest and video metadata. In an unconfigured APK it returns curated/empty data without any network call.
- Every UI caller now goes through that adapter: `youtube-discovery.tsx`, `youtube-home-shelves.tsx`, `youtube-theater.tsx`, `youtube-search-autocomplete.tsx`, `command-palette.tsx`.
- The server-side downloader and RSS inspect paths use `resolveApiUrl()` and return an explicit "no API service in this build" state instead of a dead same-origin request.
- `scripts/build-android-static.mjs` bakes `TM_API_BASE_URL` into the bundle as `NEXT_PUBLIC_TM_API_BASE_URL` and records it (non-secret) in `build-info.json`.
- `tests/platform-api-runtime.test.ts` covers origin selection, URL building, the no-network path, and HTTP errors.

## 5. Phase 6 — Local data migration (done)

- `modules/backup/backupArchive.ts` builds a versioned JSON backup (`BACKUP_SCHEMA_VERSION = 1`, `appId: "tm-youtube"`) with tracks, playlists, playlist items, history, favorites, YouTube bookmarks, podcast feeds, provider configs, app settings and playback state.
- Never exported: `localCookieVault*`, every `google*` table, `downloadJobs`, `runtimeStates`, `runtimeAssets`. A backup cannot read them: the store interface only accepts table names from `BACKUP_TABLES`.
- Import validates the app id, the schema version (a newer file is rejected), the archive size (32 MB) and the row count, drops rows without a usable key, and reports what it ignored.
- Duplicate policy is deterministic: a row is written only when it is missing or strictly newer (`updatedAt`/`createdAt`/`addedAt`/`playedAt`). Importing the same file twice writes nothing the second time.
- Writes are per-table primary-key upserts, so an interrupted import keeps valid rows and a re-run converges.
- UI: `/settings/storage` has **Export Backup** (downloads `tm-youtube-backup-<time>.json`) and **Import Backup** (file picker).
- Media files (OPFS audio/video) are not in the archive; the import report says so, and the files must be imported again on the new origin.
- `tests/backup-archive.test.ts` covers export, parse/validate, duplicate policy and a double import.

## 6. Phase 7 — Native playback and Cookie Vault hardening (code done, device QA open)

Playback:

- Media3 is the single playback owner. `PlaybackController` reads status, item, position, duration, volume, queue, queue index, repeat and shuffle from the live `MediaController`, and every command goes through `PlaybackCommandRouter`, which rejects a stale WebView generation.
- `setQueue`, `setPlaybackOptions` and `skip` cover queue/repeat/shuffle; `GET_NATIVE_PLAYBACK_STATE` and the `NATIVE_PLAYBACK_STATE` event keep the WebView store in sync.
- `PlaybackService` builds a `MediaSession` from the Media3 defaults, so the stock notification shows Previous, Play/Pause and Next only. No custom notification code exists.

Credential vault:

- `security/VaultLifecyclePolicy.kt` holds the pure lifecycle rules: reconcile on start, lock, delete, status and the release decision. `LocalCookieVault` uses it, so the rules are unit-tested without Android.
- The AndroidKeyStore vault is the only credential source in the APK. The ciphertext lives in `noBackupFilesDir`, `android:allowBackup="false"` is set and the backup/data-extraction rules exclude the vault.
- Unlock is explicit: only the Settings sheet and `UNLOCK_LOCAL_CREDENTIAL` can unlock. `RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE` never unlocks and never prompts (`VaultLifecyclePolicy.PROMPTS_ON_EXTRACTION = false`).
- Lock, delete and the 15-minute auto-lock zero the RAM jar. A session-only jar becomes `needs-reimport`; a delete clears the counts and keeps only the user's preferences; a permanently invalidated key also becomes `needs-reimport`.
- No credential is logged: `app/src/main` has no `Log`/`println` call, the status snapshot carries counts only, and the jar is returned once to extractor memory.
- `VaultLifecyclePolicyTest` covers reconcile, lock, delete, status and release decisions.

## 7. Still open (Phase 5 and device QA)

- Android Firebase/Google auth adapter (the `/__/auth/*` rewrite does not exist in the APK).
- Backup/export from the PWA origin and import through SAF (browser storage is origin-scoped and will not appear in the APK automatically).
- OPFS/WASM capability report on real Android System WebView versions.
- Device QA per plan §13.4, including the network-independence proof: lock screen and notification controls, background playback, process restart, vault lock/unlock/delete, and the offline shell. None of it has been run on a real device yet.
