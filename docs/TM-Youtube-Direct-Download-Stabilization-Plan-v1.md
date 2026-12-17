# TM-Youtube — Direct Download Stabilization & Client-First Remediation Plan

**Document:** `TM-Youtube-Direct-Download-Stabilization-Plan-v1.md`  
**Repository:** https://github.com/tuanmjnh/tm-youtube  
**Target branch:** `fix/direct-download-client-first`  
**Baseline `main` inspected:** `435e2840ea669818bd82f1f84dd28dc8efdfee06`  
**Inspection date:** 2026-12-13  
**Priority:** Make direct media downloads work reliably on the deployed Web/PWA first, without routing media bytes through TM-Youtube servers.

---

## 1. Executive decision

The immediate goal is **not** to make every website downloadable. The immediate goal is to make the deployed Web/PWA reliably download **eligible direct HTTP(S) media URLs** to the user's device, with clear capability detection and truthful errors.

The repo already has a browser-side progressive download path:

1. `DirectHttpProvider.inspect()` inspects a direct URL.
2. `createDownloadJob()` creates a local job.
3. `runProgressiveTransfer()` fetches the URL with `mode: 'cors'`.
4. The response body is read as a stream.
5. Chunks are written to OPFS.
6. The user exports the completed file to the device.

This is a valid client-side architecture. It does not require the media bytes to pass through Vercel, Cloudflare, or a TM-Youtube API server.

However, it only works when the source server permits browser access through CORS. Hosting changes cannot override a source website's CORS policy.

### First release acceptance target

A user opens the deployed Web/PWA, pastes a direct public HTTPS media-file URL from a test origin that permits CORS, chooses the format if relevant, starts the download, sees real progress, and saves the completed file locally.

During this flow:

- Media bytes travel from the source host directly to the user's browser/device.
- TM-Youtube hosting serves only the application shell and static assets.
- No `/api/downloader/fetch`, `/api/ytdlp-proxy`, server-side yt-dlp, or server media relay is called.
- The file is streamed into OPFS; it is not accumulated as one giant JavaScript `Uint8Array`.
- If the source blocks CORS, the app explains that direct browser download is unavailable. It must not silently relay the media through a server.

This first release is separate from YouTube downloading. Preserve `YOUTUBE_OFFICIAL_PLAYER_ONLY` and all existing source-policy restrictions.

---

## 2. Repository baseline and verified observations

The following files were read on `main` at the baseline commit above.

### 2.1 Existing browser direct-download path

- `modules/downloader/providers/directHttpProvider.ts`
- `modules/downloader/providers/providerRegistry.ts`
- `modules/downloader/transfer/transferManager.ts`
- `app/downloads/page.tsx`
- `storage/opfs/opfsStorage.ts`

`DirectHttpProvider` uses browser `fetch()` with `mode: 'cors'`, checks media metadata, and returns a direct format descriptor. The transfer manager later streams the response body into OPFS using a `ReadableStream` reader and `openOpfsWritable()`.

The progressive transfer code already stores resume metadata such as ETag, Last-Modified, Accept-Ranges, byte offset, and Content-Range. This is a good foundation, but the behavior needs stronger validation and browser-deployment tests.

### 2.2 Existing server fallback is contrary to strict client-only behavior

`modules/downloader/transfer/transferManager.ts` currently contains:

- `shouldFallbackToServer()`
- `switchJobToServer()`
- `runClientYtDlpTransfer()`

The client yt-dlp path switches a job to `/api/downloader/fetch` when the estimated size exceeds a guardrail or when the in-browser extractor fails. `createDownloadJob()` also creates a server URL for yt-dlp jobs whose engine is not `client`.

This behavior may remain available in a separately named server-assisted mode if the product deliberately supports it, but it must never happen silently in Client-only mode.

### 2.3 Browser extractor is not a universal direct downloader

`modules/downloader/extractors/ytDlpClient.ts` uses:

- `yt-dlp-wasm`
- Pyodide
- FFmpeg WASM
- JSPI-capable browser APIs
- a CORS proxy configured by `NEXT_PUBLIC_YTDLP_PROXY_URL`, otherwise `/api/ytdlp-proxy`

It currently returns a complete output buffer (`Uint8Array`) before the transfer manager writes it into OPFS. This is memory-intensive for large files.

The default proxy path is not available in a static deployment unless a separately deployed proxy is configured. Do not pretend that the static app has a local Next.js API route.

### 2.4 Android direct downloader has a separate lifecycle

Relevant files:

- `modules/downloader/transfer/nativeMediaDownload.ts`
- `android/app/src/main/java/com/tmyoutube/companion/download/NativeMediaDownloader.kt`
- Android Native Bridge files under `android/app/src/main/java/com/tmyoutube/companion/web/`

The Android downloader uses the Android network stack and writes to MediaStore / app Downloads. This can avoid browser CORS for eligible direct HTTP(S) resources, but it is not yet a complete background download manager.

Current concerns include permissive URL classification, HEAD-only probing, automatic redirect following, no verified redirect-host policy, and incomplete pause/cancel/resume ownership. Treat Android hardening as a later workstream after the deployed Web direct-download path is stable.

### 2.5 Current CI evidence

At inspection time, the latest baseline commit had successful GitHub Actions runs:

- CI/CD Pipeline run `49108130473`
- Build Android Companion APK run `49108130499`

This confirms the current pipelines completed successfully. It does **not** prove browser direct downloads work on a deployed domain, nor does it prove Android download lifecycle behavior on a physical device.

---

## 3. Scope boundaries

### In scope for Phase 1

- Direct public HTTPS media files.
- Audio/video files with a valid media response.
- Browser-side CORS fetch.
- Streaming response chunks into OPFS.
- Real progress and accurate completion state.
- Local export/save to the user's device.
- Client-only mode with no server media fallback.
- Static Web/PWA deployment compatibility.
- Useful error messages and deployment smoke tests.

### Out of scope for Phase 1

- Downloading YouTube watch pages or YouTube media URLs.
- Bypassing CORS, anti-bot, authentication, DRM, paywalls, or access controls.
- Guaranteeing support for every website.
- A universal yt-dlp browser replacement.
- Native Android background download redesign.
- Server-side media proxying as a hidden fallback.
- DRM-protected HLS/DASH download.
- Cookie injection into arbitrary third-party requests.

### Policy requirements

- Preserve `YOUTUBE_OFFICIAL_PLAYER_ONLY`.
- YouTube Watch remains on the official YouTube IFrame Player.
- Do not enable generic YouTube downloading through a different provider or hostname alias.
- Do not restore shared server-side cookie endpoints or deployment-wide cookie environment variables.
- Do not use a proxy to evade website restrictions. A proxy is a separate network intermediary and can observe traffic and credentials sent through it.

---

## 4. Required architecture

### 4.1 Separate the download modes explicitly

Introduce a typed runtime setting, for example:

```ts
type DownloadNetworkMode =
  | 'client-only'
  | 'server-assisted';
```

Default for the deployed Web/PWA should be `client-only`.

The setting must be visible in Settings → Downloads / Network, or be a build-time product policy if the user should not be able to change it.

In `client-only` mode:

- Direct HTTP(S) uses browser fetch + OPFS.
- Eligible HLS uses browser fetch + OPFS segment staging, only when the playlist and every segment are CORS-readable and the stream is non-DRM.
- yt-dlp WASM may be offered only when all required browser capabilities and a configured, trusted proxy are available.
- Unsupported sources fail with a reason.
- No API route is called to fetch, inspect, or relay media.
- No silent switch to server engine is allowed.

In `server-assisted` mode, any server processing must be explicit, disclosed, and separately configured. Do not enable it by default just because a browser request failed.

### 4.2 Keep direct download separate from extraction

Use this decision sequence:

```text
User submits URL
  |
  v
Source policy gate
  |
  +-- blocked by policy --> show policy reason
  |
  v
Direct URL candidate?
  |
  +-- yes --> CORS metadata probe
  |             |
  |             +-- media response and readable --> direct stream to OPFS
  |             |
  |             +-- HTML response --> classify as page, not media
  |             |
  |             +-- CORS blocked --> explain limitation; do not proxy silently
  |
  +-- no / page URL --> provider registry
                    |
                    +-- supported client extractor --> client extractor path
                    |
                    +-- unsupported --> show unsupported reason
```

A direct URL candidate is not proof of a media file. Confirm the response before creating a download job.

### 4.3 Data path for successful direct download

```text
Deployed static Web/PWA
       |
       | fetch(url, mode: "cors")
       v
Publisher's HTTPS media host
       |
       | ReadableStream response body
       v
Browser ReadableStream reader
       |
       | bounded chunks
       v
OPFS writable file
       |
       v
Local completed download record
       |
       v
User exports/saves file to device
```

No TM-Youtube media server is in this path.

---

## 5. Implementation tasks

## Phase 0 — Branch, baseline, and regression inventory

1. Create branch `fix/direct-download-client-first` from the current latest `main`.
2. Record the exact base commit in the PR.
3. Run the existing lint, typecheck, unit tests, Web build, and Android build before changing code.
4. Record any pre-existing failures; do not attribute them to this work.
5. Add a short `docs/DIRECT_DOWNLOAD_SUPPORT_MATRIX.md` describing supported and unsupported cases. ✅ Done (`docs/DIRECT_DOWNLOAD_SUPPORT_MATRIX.md`).

Acceptance:
- The branch is based on the latest `main`.
- Baseline checks and existing failures are recorded.
- No unrelated UI redesign or broad refactor is included.

## Phase 1 — Make deployed direct HTTP download reliable

Primary files:

- `modules/downloader/providers/directHttpProvider.ts`
- `modules/downloader/providers/providerRegistry.ts`
- `modules/downloader/transfer/transferManager.ts`
- `modules/downloader/transfer/*`
- `storage/opfs/opfsStorage.ts`
- `app/downloads/page.tsx`

### 5.1 Improve URL and media classification

- Parse and normalize the URL once.
- Require HTTPS for remote direct downloads.
- Reject unsupported schemes, credentials embedded in URL, localhost/private/link-local targets where applicable, and policy-blocked hosts.
- Never treat an arbitrary HTML page as a media file merely because the URL has an extension.
- Use response `Content-Type`, `Content-Disposition`, `Content-Length`, `Content-Range`, and a bounded byte-range probe where possible.
- Do not assume that HEAD is supported.
- Do not assume that a URL ending in `.mp4` guarantees the response is an MP4 file.
- Do not read an unbounded response merely to classify it.

### 5.2 Probe strategy

Implement a bounded probe strategy:

1. Try `HEAD` with `mode: 'cors'`.
2. If HEAD returns `405` or `501`, use a `GET` request with `Range: bytes=0-1`.
3. If HEAD is blocked or fails in a way that may be method-specific, optionally attempt one bounded Range GET, subject to the same CORS policy.
4. Cancel the probe response body immediately after reading the required metadata/bytes.
5. If the browser reports a CORS/network error, classify it as `CORS_OR_NETWORK_BLOCKED`; do not claim the source definitely lacks the file.
6. If the response is `text/html`, classify it as a webpage.
7. If the server ignores Range and starts a full response, cancel immediately and do not continue downloading during inspection.
8. Respect the caller's AbortSignal.

CORS may prevent JavaScript from reading response headers. Do not infer missing headers as zero values. Keep metadata optional.

### 5.3 Correct CORS and Range semantics

For a publisher to support reliable browser direct download, it generally needs:

- `Access-Control-Allow-Origin` permitting the deployed app origin (or `*` for non-credentialed public resources).
- `Access-Control-Allow-Methods` including GET and HEAD if HEAD is used.
- `Access-Control-Allow-Headers` permitting `Range` and any request headers used by the app.
- `Access-Control-Expose-Headers` for headers the app needs to read, such as:
  - `Content-Length`
  - `Content-Range`
  - `Accept-Ranges`
  - `ETag`
  - `Last-Modified`
  - `Content-Disposition`

Do not tell users to add headers to a source they do not control. Show a helpful message that the publisher must permit CORS.

### 5.4 Stream to OPFS

- Keep the current ReadableStream → OPFS approach for direct HTTP media.
- Never convert a large direct response into one complete `ArrayBuffer` or `Blob` before writing it.
- Use bounded chunk writes and periodically persist progress.
- Handle `reader.cancel()`, `AbortSignal`, OPFS write errors, storage quota errors, and app interruption.
- Close the OPFS writable only after the stream completes successfully.
- Abort and clean up partial output on cancel or unrecoverable error, unless the job is intentionally resumable.
- Check available storage where possible; keep the estimate advisory because browser quotas can change.
- Ensure a failed write never leaves a job marked `completed`.

### 5.5 Range resume correctness

- Resume only when the source supports byte ranges.
- Persist ETag or Last-Modified validators when exposed.
- Send `Range: bytes=<offset>-` and `If-Range` when a validator exists.
- Require a valid `206 Partial Content` and matching `Content-Range` start before appending.
- If the server returns `200`, restart from byte zero and truncate/recreate the OPFS file. Never append a full response to a partial file.
- If validators changed, restart rather than corrupting the file.
- Handle `416 Range Not Satisfiable` by validating whether the existing file is complete; otherwise restart safely.
- Add tests for malformed and inconsistent Content-Range values.

### 5.6 Provider registry behavior

- Preserve the Direct HTTP provider's ability to decline an HTML page and allow a supported page extractor to inspect it.
- Do not interpret a CORS failure as proof that yt-dlp will work.
- Do not automatically send the original URL to a server route when direct inspection fails.
- Preserve source policy decisions and warnings when a fallback provider is tried.
- If no eligible provider can inspect the URL, return a clear unsupported/CORS explanation.

## Phase 2 — Strict client-only execution policy

Primary file:

- `modules/downloader/transfer/transferManager.ts`

Related files:

- `modules/downloader/extractors/ytDlpClient.ts`
- `modules/downloader/providers/ytDlpProvider.ts`
- `modules/platform/api/runtimeConfig.ts`
- Settings UI and downloader configuration types

Requirements:

1. Add an explicit `client-only` execution policy.
2. Ensure direct HTTP jobs always use the browser transfer path on Web/PWA.
3. In `client-only` mode, remove/disable every call path that:
   - invokes `/api/downloader/inspect`,
   - invokes `/api/downloader/fetch`,
   - invokes `/api/ytdlp-proxy` as an implicit same-origin default,
   - switches a client job to the server after a memory guardrail,
   - retries failed client extraction through a server endpoint.
4. If yt-dlp WASM cannot run because JSPI is unavailable, report `CLIENT_ENGINE_UNSUPPORTED`.
5. If the configured proxy is missing, report `EXTRACTION_PROXY_NOT_CONFIGURED` for extractor-only sources.
6. If the proxy is unavailable, report `EXTRACTION_PROXY_UNAVAILABLE`.
7. If OPFS is unavailable, report `OPFS_UNSUPPORTED`.
8. If browser storage is full, report `QUOTA_EXCEEDED`.
9. Never downgrade the job to a server engine without explicit user consent and a visible mode change.
10. Add tests that spy on `fetch()` and assert no request is made to `/api/downloader/fetch`, `/api/downloader/inspect`, or `/api/ytdlp-proxy` in strict direct-download mode.

Do not remove server endpoints from the Web server build unless all current server-assisted use cases have been intentionally migrated. The requirement is that Client-only mode cannot call them.

## Phase 3 — Downloads UI and diagnostics

Primary file:

- `app/downloads/page.tsx`

Add or improve:

- Download method label: `Direct browser download`, `Client extractor`, `Android native`, or `Server-assisted` (only if explicitly enabled).
- A visible note that direct browser download requires publisher CORS permission.
- Clear source-specific error messages.
- A diagnostic detail panel that shows non-secret information:
  - source hostname,
  - method,
  - HTTP status if readable,
  - content type,
  - whether range is supported,
  - CORS status category,
  - OPFS/storage status,
  - retry/resume availability.
- Never display cookies, authorization headers, proxy keys, or signed URL query secrets in logs or diagnostics.
- Avoid showing the full signed source URL in a public telemetry event.
- Do not show a false 100% or completed state before OPFS close and finalization succeed.
- Explain that browser downloads may stop when the browser is closed or the OS suspends the tab.

Suggested error categories:

| Code | User-facing meaning |
|---|---|
| `CORS_BLOCKED` | The source does not allow this web app to read the media response. |
| `NETWORK_ERROR` | The browser could not reach the source. |
| `HTTP_401` | The source requires authentication. |
| `HTTP_403` | The source denied access. |
| `HTTP_404` | The media URL no longer exists. |
| `NOT_MEDIA` | The URL returned a webpage or unsupported content. |
| `RANGE_UNSUPPORTED` | Download can work from the start, but resume is unavailable. |
| `OPFS_UNSUPPORTED` | This browser context cannot use the required local file storage. |
| `QUOTA_EXCEEDED` | Browser storage is insufficient. |
| `CLIENT_ENGINE_UNSUPPORTED` | The optional client extractor needs browser capabilities not available here. |
| `POLICY_BLOCKED` | The source is disallowed by the app's source policy. |

## Phase 4 — Static deployment configuration

The deployed Web/PWA must not require Next.js server runtime for the Phase 1 direct-download path.

Preferred deployment target for static assets:

- Cloudflare Pages static hosting, or another static host with correct MIME types, HTTPS, SPA/Next static route handling, and immutable asset caching.
- Do not deploy a media relay or proxy as part of the static app.
- Do not assume Cloudflare Pages or any other host can fix CORS on publisher domains.

Required deployment checks:

1. Build the Web/PWA static output using the repo's supported static build command.
2. Verify `/downloads` loads directly when pasted into a new browser tab.
3. Verify JavaScript workers, WASM, fonts, icons, and vendor assets load with correct MIME types.
4. Verify Content Security Policy permits only required worker/WASM resources.
5. Verify service worker and PWA caching do not cache media responses unintentionally.
6. Verify no API route is required for direct HTTP download.
7. Verify browser console has no missing static assets or cross-origin isolation errors.
8. Keep a separate deployment mode for the existing Next.js server app if other features still require Route Handlers.

Do not move the media payload through Cloudflare Workers, Vercel Functions, or another host merely to make a CORS failure disappear. That changes the data path and incurs bandwidth/limits; it does not make the download client-only.

## Phase 5 — Android follow-up (not a blocker for Web Phase 1)

Primary files:

- `modules/downloader/transfer/nativeMediaDownload.ts`
- `android/app/src/main/java/com/tmyoutube/companion/download/NativeMediaDownloader.kt`
- Native bridge protocol and download job storage.

Required follow-up:

1. Replace permissive `isNativeDirectMediaUrl()` routing with an explicit direct-media capability/probe result.
2. Do not classify every HTTPS non-YouTube URL as a direct media file.
3. Probe using HEAD, then bounded Range GET when needed.
4. Reject `text/html`, unsupported MIME types, and invalid responses before queueing.
5. Revalidate every redirect target; do not rely on automatic redirect following without policy checks.
6. Enforce HTTPS and a safe host/IP policy. Reject loopback, private, link-local, and other prohibited destinations after DNS resolution; protect against DNS rebinding.
7. Add real native cancellation and pause/resume semantics. UI state must reflect the actual native job state.
8. Move durable/background work to Android DownloadManager or a properly designed WorkManager foreground worker where appropriate.
9. Persist native job state so process death does not leave a permanently active job.
10. Add physical-device tests for Wi-Fi/mobile network transitions, screen-off behavior, process death, storage-full, redirects, and cancellation.

Do not claim Android background download is complete just because the APK builds.

## Phase 6 — Optional yt-dlp WASM improvements

This is not required to ship the first direct-download milestone.

- Keep yt-dlp WASM an optional provider for supported sites and supported browser environments.
- Verify the configured proxy is trusted and separately deployed.
- Make proxy use visible; the proxy operator can observe traffic and may see credentials sent through it.
- Do not promise universal site support.
- Do not bypass bot challenges, authentication, DRM, paywalls, or platform restrictions.
- Investigate streaming output from the WASM engine into OPFS only if the engine API supports a genuine chunk callback/stream. Do not claim streaming if the library returns one complete buffer.
- If the engine only returns a complete buffer, enforce a conservative memory guardrail and fail clearly in Client-only mode rather than silently switching to server.
- Verify Pyodide, FFmpeg core, wheel, and yt-dlp WASM assets are pinned, integrity-checked where practical, and served with correct MIME/CSP configuration.
- Document cold-start download size and cache behavior.

---

## 6. Testing plan

### 6.1 Unit tests

Add tests for:

- URL normalization and unsafe URL rejection.
- Direct media classification.
- HEAD success.
- HEAD 405/501 followed by Range GET.
- HEAD blocked but Range GET allowed.
- `text/html` response.
- CORS/network rejection.
- HTTP 401/403/404/5xx.
- Missing or unreadable Content-Length.
- Missing Accept-Ranges.
- Valid and invalid Content-Range.
- ETag/Last-Modified resume validation.
- Server returns 200 to a Range request: restart from zero, do not append.
- 416 response.
- OPFS write failure and quota exceeded.
- Abort during probe and during stream.
- Cleanup of incomplete files.
- Completion only after writable close.
- Client-only mode never calls server routes.
- Provider registry does not bypass source policy.
- YouTube source policy remains blocked for generic downloads.

### 6.2 Browser integration tests

Use a controlled local test server with separate origins and known response behavior.

Create test endpoints:

1. `/media/cors/video.mp4` — valid CORS, Content-Length, Accept-Ranges, ETag.
2. `/media/cors/audio.mp3` — valid CORS audio.
3. `/media/no-head/video.mp4` — HEAD returns 405, Range GET works.
4. `/media/no-range/video.mp4` — full GET works, Range unsupported.
5. `/media/html/page` — returns `text/html`.
6. `/media/no-cors/video.mp4` — no CORS headers.
7. `/media/forbidden/video.mp4` — returns 403.
8. `/media/range-invalid/video.mp4` — intentionally malformed Content-Range.
9. `/media/redirect/allowed` — redirects to another allowed test host.
10. `/media/redirect/disallowed` — redirects to a prohibited test target and must be rejected where the client/native policy can inspect it.

Assertions:

- Valid CORS audio/video downloads complete.
- Progress increases monotonically.
- OPFS file size matches expected fixture size.
- Exported file opens and matches fixture checksum.
- No media request hits the TM-Youtube app origin.
- No `/api/downloader/fetch`, `/api/downloader/inspect`, or proxy route is called in Client-only mode.
- CORS-blocked case reports `CORS_BLOCKED` and does not silently fallback.
- Page URL reports `NOT_MEDIA` or routes to a permitted page extractor; it is not saved as an MP4.
- Resume produces a byte-identical file.
- Cancel stops network consumption and removes or preserves partial data according to the documented policy.

### 6.3 Deployed smoke tests

Run these against the actual deployed Web/PWA URL, not only localhost.

Use a controlled CORS-enabled test origin under project control. Do not rely on a random third-party URL because its CORS policy can change.

Required smoke test:

1. Open deployed `/downloads`.
2. Paste a known CORS-enabled test MP4 URL.
3. Inspect and queue it.
4. Confirm direct browser method is selected.
5. Confirm progress and bytes increase.
6. Wait for completion.
7. Export/save to the device.
8. Verify file size and checksum.
9. Inspect browser Network panel: media bytes must flow from the test media host to the browser, not through the app deployment.
10. Confirm no app API/proxy media route is called.

Repeat for audio.

Test at least current Chrome desktop and Android Chrome. Add Safari/iOS only if it is an explicit supported platform; document browser limitations.

### 6.4 Android tests

For Phase 5:

- Native direct file URL.
- HTML URL rejected.
- HEAD unsupported with Range fallback.
- Redirect to blocked host rejected.
- Cancel stops the underlying request.
- Pause/resume matches actual native state.
- App process death and recovery.
- File appears in Downloads/MediaStore and is readable.
- Device network change and storage exhaustion.

A successful GitHub Actions APK build is not evidence of these physical-device tests.

---

## 7. Definition of Done

### Phase 1 — Web/PWA direct download

All must pass:

- [ ] A CORS-enabled direct HTTPS audio file downloads from the deployed app.
- [ ] A CORS-enabled direct HTTPS video file downloads from the deployed app.
- [ ] The transfer streams to OPFS; it does not buffer the entire file in JS memory.
- [ ] Progress and file size are accurate.
- [ ] User can export/save the file.
- [ ] Resume is correct when the server supports Range and validators.
- [ ] If Range is unavailable, the UI reports that resume is unavailable but a fresh download can still work.
- [ ] If CORS is blocked, the UI explains the publisher-side limitation.
- [ ] No silent server fallback occurs.
- [ ] No media bytes pass through TM-Youtube hosting.
- [ ] YouTube generic download remains blocked by policy.
- [ ] Existing Web/PWA build and tests pass.

### Phase 2 — Android direct download

All must pass separately:

- [ ] Direct media classification is based on verified response metadata.
- [ ] Redirect policy is enforced for every hop.
- [ ] Native job cancellation actually stops the network transfer.
- [ ] Pause/resume is real and tested.
- [ ] Background and process-death behavior is documented and tested.
- [ ] Physical-device test evidence is attached to the PR.

### Release communication

Do not advertise “downloads every website”, “never blocked”, “fully client-side for all sources”, or “works without any proxy”.

Accurate wording:

> Direct downloads are supported for HTTPS media sources that permit browser access through CORS. Eligible direct media is transferred from the source to the user's device without passing through TM-Youtube media servers. Other sources may require a compatible client extractor or may be unsupported.

---

## 8. Required PR deliverables

The implementation PR must include:

1. Summary of the actual root causes fixed.
2. Files changed and why.
3. Before/after download flow diagram.
4. Client-only mode behavior and proof that no server media fallback is called.
5. Unit and browser integration test results.
6. Deployed Web/PWA smoke-test URL and evidence.
7. Network panel evidence showing the media host as the response source.
8. Fixture file sizes/checksums.
9. Known source/browser limitations.
10. Android follow-up items clearly separated from Web Phase 1.

Do not merge to `main` solely because the application compiles. The deployed direct-download smoke test is a release gate.

---

## 9. Suggested implementation order for the coding agent

1. Inspect the latest branch and confirm the baseline SHA has not moved. Rebase the work branch if `main` advanced.
2. Add tests first for current direct provider and transfer behavior.
3. Fix DirectHttpProvider classification and bounded probe.
4. Fix Range/If-Range resume semantics and OPFS stream lifecycle.
5. Add strict Client-only mode and tests that forbid server fallback.
6. Improve Downloads UI diagnostics and method labels.
7. Configure a static Web/PWA deployment target without requiring media API routes.
8. Run browser integration tests against controlled origins.
9. Deploy to a preview URL and run the deployed smoke test.
10. Only then proceed to Android native lifecycle improvements and optional yt-dlp WASM work.

**Do not start by replacing the hosting provider or rewriting the downloader. Stabilize the existing browser direct-stream-to-OPFS path first.**

---

## 10. Implementation status (2026-12-13)

### Done

| Item | Where |
|---|---|
| Phase 0 support matrix | `docs/DIRECT_DOWNLOAD_SUPPORT_MATRIX.md` |
| `DownloadNetworkMode` setting, default `client-only` | `modules/downloader/policies/networkMode.ts`, toggle in Downloads page |
| `createDownloadJob()` refuses server jobs in client-only | `modules/downloader/transfer/transferManager.ts` |
| No server switch on the size guardrail; job fails with `CLIENT_ONLY_SIZE_LIMIT` | `transferManager.ts` |
| No server fallback after a failed in-tab extraction (`isServerFallbackAllowed()`) | `transferManager.ts` |
| No `/api/downloader/inspect` call in client-only | `modules/downloader/providers/ytDlpProvider.ts` |
| No implicit `/api/ytdlp-proxy` default in client-only; reports `EXTRACTION_PROXY_NOT_CONFIGURED` | `modules/downloader/extractors/ytDlpClient.ts` |
| Download method label on every job (direct browser / client extractor / Android native / server-assisted) | `modules/downloader/domain/jobDiagnostics.ts`, `/downloads` queue |
| Diagnostics panel: source host, method, Range resume, OPFS, error code | `/downloads` job details dialog |
| CORS note in the queue form | `/downloads` |
| Unit tests for the mode, fallback rule, method labels and host parsing | `tests/downloader-network-mode.test.ts` |

### Open

- Bounded probe hardening in `directHttpProvider.ts` (HTTPS-only rejection, one Range GET when HEAD is CORS-blocked, cancel an ignored-Range full response) — partially present; needs the extra cases from §5.2.
- Browser integration tests against controlled test origins (§6.2).
- Deployed Web/PWA smoke test and Network panel evidence (§6.3).
- Android native hardening (§Phase 5).
- yt-dlp WASM memory/streaming review (§Phase 6).

Do not treat this status list as a release gate. The deployed smoke test in §6.3 remains the gate.
