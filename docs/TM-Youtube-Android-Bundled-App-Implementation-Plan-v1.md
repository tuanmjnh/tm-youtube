# TM-Youtube — Android Bundled App Implementation Plan

**Document:** `TM-Youtube-Android-Bundled-App-Implementation-Plan-v1.md`  
**Version:** 1.0  
**Prepared:** 2026-12-12  
**Repository:** `https://github.com/tuanmjnh/tm-youtube`  
**Audited branch:** `main`  
**Audited HEAD:** `88c466bf9a903dec504cd4dfde2289a2b6e34aa5`  
**Implementation branch:** `feat/android-bundled-webview`  
**Base commit:** `88c466bf9a903dec504cd4dfde2289a2b6e34aa5`

---

## 1. Mission and required outcome

Upgrade TM-Youtube Android from a **remote-WebView companion** into a **bundled hybrid Android application**.

The APK must contain the built TM-Youtube frontend and the static resources required to start and use the app's local features. On launch, Android must load the frontend from assets packaged in the APK through AndroidX `WebViewAssetLoader`; it must not load the application shell from Vercel or another remote website.

Keep one shared product/UI codebase and preserve the existing Web/PWA deployment. The project must have two independently buildable targets:

1. **Web/PWA target:** retain the current Next.js server build, server Route Handlers, and existing web deployment behavior.
2. **Android bundled target:** generate a static frontend bundle, package it into the Android app, and use Kotlin/native adapters for Android-specific capabilities and any operations that cannot run in a static frontend.

The APK must be able to:

- Launch and render its complete application shell without Internet access.
- Navigate between bundled application screens without contacting Vercel.
- Read and write supported local data without a remote database.
- Play supported local media without Internet access.
- Use native Android Media3, Cookie Vault, notification, and OS integrations already present in the project.
- Use online services directly or through an explicitly configured independent API service when Internet is available.

**Important distinction:** “No Vercel dependency” does not mean “all functionality is offline.” YouTube search, official YouTube embeds, Google authentication, remote metadata, and online media sources still require their upstream services and an Internet connection. Vercel must not be a mandatory application-shell host or an implicit Android API fallback.

## 2. Existing repository baseline — do not assume older architecture

The implementation agent must first fetch the latest `main` and verify its HEAD. This document is based on the repository state observed at:

`88c466bf9a903dec504cd4dfde2289a2b6e34aa5`

Latest observed commits include:

- `88c466bf` — Windows prerequisites for local Android APK builds.
- `5e0c53cc` — fix Gradle build script and pin Build Tools 36.
- `1af9f445` — mark `android/gradlew` executable.
- `685aee0f` — add Android native companion and web bridge.
- `9192b504` — Media3 version and Robolectric test runner changes.

At the audited HEAD:

- The root app is Next.js 15 / React 19 / TypeScript / Tailwind CSS.
- `next.config.ts` uses `output: "standalone"` and marks the yt-dlp-WASM and Pyodide packages as server-external packages.
- The Android app is Kotlin + Jetpack Compose and embeds a WebView.
- `MainActivity.kt` creates the WebView and uses `originPolicy.primaryOrigin` as its starting URL.
- `android/app/build.gradle.kts` defaults `WEB_APP_ORIGIN` to `https://tm-youtube.vercel.app`.
- `android/README.md` explicitly describes the APK as a wrapper around the live HTTPS web workspace.
- The Android workflow now successfully runs lint, Kotlin unit tests, and `assembleDebug` on the audited HEAD.
- The observed Android CI run is successful: `https://github.com/tuanmjnh/tm-youtube/actions/runs/48944727872`.
- The uploaded debug APK artifact is approximately 20.2 MB. That is the current remote-WebView companion APK, not proof that the complete frontend is bundled.
- Release signing was skipped in that CI run because release keystore secrets were not configured.

Relevant current files (re-check before editing):

- `package.json`
- `next.config.ts`
- `app/layout.tsx`
- `app/api/youtube/search/route.ts`
- `app/api/youtube/home/route.ts`
- `app/api/youtube/video/[videoId]/route.ts`
- `app/api/youtube/categories/route.ts`
- `app/api/youtube/suggest/route.ts`
- `app/api/ytdlp-proxy/route.ts`
- `app/api/downloader/inspect/route.ts`
- `app/api/downloader/fetch/route.ts`
- `modules/platform/androidNativeBridge.ts`
- `modules/platform/platformTypes.ts`
- `modules/player/ports/playbackPort.ts`
- `modules/player/controller/playerCoordinator.ts`
- `modules/downloader/extractors/ytDlpClient.ts`
- `modules/youtube/cookieVault/localCookieVault.ts`
- `android/app/src/main/java/com/tmyoutube/companion/MainActivity.kt`
- `android/app/src/main/java/com/tmyoutube/companion/web/OriginPolicy.kt`
- `android/app/src/main/java/com/tmyoutube/companion/web/TmYoutubeWebViewClient.kt`
- `android/app/src/main/java/com/tmyoutube/companion/web/WebNativeMessageBridge.kt`
- `android/app/src/main/java/com/tmyoutube/companion/security/LocalCookieVault.kt`
- `android/app/src/main/java/com/tmyoutube/companion/playback/PlaybackService.kt`
- `.github/workflows/android-apk.yml`
- `android/README.md`

This is a source-guided implementation plan, not a claim that the code has already been changed. Do not assume every path above is unchanged; inspect the current source and adapt while preserving the decisions below.

## 3. Product and architecture decisions

### 3.1 Decisions that must be preserved

1. Keep the existing Next.js Web/PWA build working. Android work must not silently replace the web deployment target.
2. Bundle the Android frontend into the APK. No production APK should silently fall back to `https://tm-youtube.vercel.app` when local assets are missing.
3. Use one shared UI and feature implementation. Do not create a second manually maintained Android UI.
4. Use `WebViewAssetLoader` and a local HTTPS-like origin, not `file://` URLs.
5. Keep Android native functions behind the existing native bridge / platform ports. Do not expose arbitrary native methods to the web page.
6. The APK uses Android Keystore Cookie Vault as its only credential vault. Web/PWA Cookie Vault remains browser-only.
7. Cookie unlock is explicit in Settings. Extraction must never open a surprise biometric prompt.
8. When native playback is active, Media3 owns playback state, queue traversal, repeat, and shuffle. The queue panel may display stable timeline order, clearly distinguished from shuffled traversal.
9. Android notification controls remain standard Media3 controls only: Previous, Play/Pause, Next.
10. Preserve the current YouTube product boundary: Watch remains the official visible YouTube IFrame Player. Do not turn this packaging project into an unreviewed YouTube extractor/download/background-playback change. Preserve `YOUTUBE_OFFICIAL_PLAYER_ONLY` and all applicable existing source-policy guards.
11. Do not add MongoDB, Firestore, or another user-history database. User library/history/preferences remain local-first unless a separately approved online feature explicitly requires a provider.
12. No server-wide Google session cookies, cookie-export endpoint, or shared `YOUTUBE_COOKIES*` environment variables.

### 3.2 Target runtime layout

```text
TM-Youtube Android APK
│
├── Kotlin / Android native host
│   ├── MainActivity + Compose host/settings
│   ├── WebViewAssetLoader
│   ├── Native message bridge
│   ├── Android Keystore Cookie Vault
│   ├── Media3 PlaybackService / MediaSession
│   ├── Android storage / SAF / file integration
│   ├── Android authentication adapter (if required)
│   └── Native network/API adapter only where justified
│
├── Bundled Web frontend (inside APK assets)
│   ├── Next.js static export output
│   ├── HTML / CSS / JavaScript / fonts / icons
│   ├── route assets and static data
│   ├── worker scripts
│   └── required WASM/vendor runtime assets according to bundle policy
│
└── Local data
    ├── IndexedDB / Dexie
    ├── OPFS where supported and validated
    ├── Android app-private files
    └── Android Keystore credential ciphertext
```

Web/PWA remains a separately deployed Next.js application:

```text
Browser / PWA
  └── Next.js standalone server
      ├── shared UI and feature modules
      ├── current Next.js Route Handlers
      └── browser-local storage / PWA service worker
```

### 3.3 Local origin

Use the reserved AndroidX WebViewAssetLoader origin:

`https://appassets.androidplatform.net/`

Choose and document one stable root mapping. Recommended target URL:

`https://appassets.androidplatform.net/`

Serve the exported frontend from a dedicated asset path internally (for example `assets/www/`) while exposing the app root as `/`. Do not require the UI to know about a remote Vercel origin.

The local origin is a secure web-style origin for WebView asset loading. It is not a public network server. Local files must be served through the asset loader's `shouldInterceptRequest` integration.

## 4. Build target design — one UI, separate runtime outputs

### 4.1 Required build commands

Add explicit scripts with stable names (adjust naming only if the repository already has an equivalent convention):

```json
{
  "scripts": {
    "build": "next build",
    "build:web": "next build",
    "build:android:web": "node scripts/build-android-static.mjs",
    "build:android:apk": "pnpm build:android:web && cd android && ./gradlew assembleDebug"
  }
}
```

The final implementation must support the equivalent commands under npm as well if the repository continues to advertise npm/AI Studio support. Do not hard-code `pnpm` into a script that cannot run with npm. Use a package-manager-neutral Node script for staging and document the actual package-manager commands.

The web build must retain its current server behavior and current CI quality checks.

The Android frontend build must produce a deterministic static output and copy it into a generated Android assets directory, for example:

`android/app/src/main/assets/www/`

Generated output should normally be ignored by Git. The Android build must fail with a clear actionable error if its expected frontend bundle is absent or incomplete; it must never silently package a blank WebView or revert to Vercel.

### 4.2 Do not simply switch the root Next config to static export

The root `next.config.ts` currently configures a standalone server. The repository also contains dynamic Route Handlers that read incoming requests, process POST bodies, proxy network requests, and use Node.js filesystem/stream APIs.

Next.js static export has no Next.js runtime server. Dynamic request-dependent Route Handlers, rewrites, middleware, request headers/cookies, server actions, and Node-only server behavior cannot be carried into the static APK output as if they were live endpoints.

**Do not make `output: "export"` the unconditional root configuration.** That would risk breaking the existing Web/PWA target.

The implementation agent must first create a small static-build proof of concept and choose a maintainable way to exclude server-only API routes from the Android build without deleting or mutating tracked source files.

Preferred implementation direction:

- Keep the root app and its shared UI as the source of truth.
- Create a deterministic temporary Android static-build workspace under an ignored directory (for example `.build/android-static/`).
- Copy the required app/UI/source/config files into that workspace.
- Exclude server-only route handlers and server-only modules from that static workspace.
- Use a dedicated Android static Next config with `output: "export"`, `images.unoptimized: true`, and no server-only externals.
- Keep all tracked root files untouched during the build.
- Build with the repository's locked dependencies; do not install a second drifting dependency graph.
- Copy the resulting `out/` contents into `android/app/src/main/assets/www/`.

A different approach is acceptable only if it is demonstrated to preserve the existing Web/PWA build while producing a real static Android bundle. Do not introduce a parallel hand-written copy of every screen.

### 4.3 Staging script requirements

The Android build script must:

1. Validate the current working directory and expected repository markers.
2. Clean only its own generated staging/output folders.
3. Copy the exact set of source folders required by the frontend, preserving relative paths and TypeScript aliases.
4. Exclude `app/api/**`, server middleware, server-only code, deployment files, local secrets, `.env*`, `.git`, `node_modules`, `.next`, Android build output, and other irrelevant paths.
5. Preserve the app's `app/`, `components/`, `modules/`, `lib/` client-safe portions, `hooks/`, `public/`, TypeScript/Tailwind/PostCSS config, and package metadata required for the static build.
6. Detect accidental imports of `node:fs`, `node:stream`, `process.env` server secrets, `next/headers`, request-bound APIs, and other server-only modules from client/static code.
7. Run the static build and capture a useful failure summary.
8. Validate that `out/index.html`, `out/_next/static/**`, manifest/icons, and expected runtime files exist.
9. Copy the output atomically into Android assets. A failed build must not leave a half-updated bundle.
10. Generate a machine-readable bundle manifest containing app version, Git commit, build timestamp, Next.js version, asset count, and total uncompressed bytes. Do not include secrets.
11. Generate a human-readable build-size report, including large assets and WASM files.
12. Support Windows paths and Windows local development. Use Node's `fs` APIs rather than fragile shell-only copying commands.
13. Never overwrite or delete source files in `app/`, `modules/`, or `android/`.

### 4.4 Next.js static compatibility audit

Before implementing broad refactors, enumerate all app routes and classify them:

- Static routes that can be prerendered.
- Dynamic path routes requiring `generateStaticParams()`.
- Dynamic routes that cannot be enumerated and need client-side query routing or another design.
- Routes that invoke request-dependent server APIs.
- Routes that perform redirects or rewrites.
- Components importing server-only Node packages.
- Image/font/worker/WASM assets that require special handling.

For Android, prefer query-driven/client-side routes for user-generated identifiers that cannot be enumerated at build time. Do not attempt to generate all possible YouTube IDs as static paths.

The current ADR states that old `/youtube/watch/[videoId]` navigation has been consolidated into `/?v=<id>`. Verify the real route tree. If an old dynamic route remains, ensure Android navigation maps it safely to the query-driven route without requiring a dynamic server redirect.

Use `trailingSlash` or a documented asset-loader path resolver consistently. Test direct loads, reloads, client-side navigation, deep links, and browser back navigation on nested routes.

### 4.5 Images and static asset handling

- Set `images.unoptimized: true` for the Android static build or use an explicit static loader.
- Ensure local fonts are bundled and resolve from the local origin.
- Ensure icons, PWA manifest, JSON files, worker files, WASM, WebAssembly wheels, and other vendor assets are included as intended.
- Verify MIME types, especially `.wasm`, `.js`, `.mjs`, `.json`, `.webmanifest`, `.woff2`, `.mp4`, `.m4a`, `.mp3`, and worker scripts.
- No static asset in the Android bundle may point to an absolute Vercel URL for the app's own JavaScript/CSS/routes.
- Third-party URLs for official upstream services, media, images, and authentication are allowed only where they are intentional and documented.

## 5. API and service separation

### 5.1 Core rule

The Android static UI must not call its own nonexistent Next.js API routes. Replace direct `fetch('/api/...')` usage with typed API/service ports and runtime-selected adapters.

Suggested structure (adapt to existing conventions; avoid duplicate abstractions):

```text
modules/platform/
  runtime/
    platformRuntime.ts
    runtimeCapabilities.ts
  api/
    apiClient.ts                 # shared interface/types
    webApiClient.ts              # uses same-origin Next.js routes
    androidApiClient.ts          # official direct APIs / configured API origin
    apiErrors.ts
  auth/
    authPort.ts
    webAuthAdapter.ts
    androidAuthAdapter.ts
  storage/
    storageCapabilities.ts
```

The exact files are illustrative. Reuse existing `modules/platform/androidNativeBridge.ts`, `platformTypes.ts`, and current service interfaces wherever possible.

### 5.2 Runtime detection

Do not use a build-time constant as the only platform detector. The same UI code should also work in ordinary browsers.

Use the existing native bridge readiness/capability handshake to identify the APK runtime. Expose a typed runtime descriptor, such as:

```ts
interface PlatformRuntimeInfo {
  platform: 'web' | 'android';
  appVersion?: string;
  webBundleVersion?: string;
  bridgeProtocolVersion?: number;
  capabilities: {
    nativePlayback: boolean;
    nativeCookieVault: boolean;
    nativeFileAccess: boolean;
    nativeAuthentication: boolean;
  };
  apiBaseUrl?: string;
}
```

The UI must handle bridge-not-ready, unsupported-version, and bridge-unavailable states without crashing. Do not expose native secrets or credential contents in this descriptor.

### 5.3 Web adapter

The Web/PWA target should continue to use the existing same-origin Next.js endpoints where applicable. Its external behavior must not regress while the Android API separation is being introduced.

### 5.4 Android adapter and API base configuration

For the APK, support an explicit API strategy:

1. **Direct official public APIs** where the upstream provider supports safe client access and the key is treated as public, appropriately restricted, and quota-monitored.
2. **Independent API service** configured by a non-secret HTTPS `TM_API_BASE_URL` / Android build property for operations that need server-side secrets, aggregation, or protected logic.
3. **Native platform service** for Android-owned capabilities such as local files, native authentication, keystore, and Media3.
4. **Clear unsupported state** when no permitted provider is configured. Do not silently call the old Vercel origin.

The API base URL is configuration, not a secret. Never place a private API key, OAuth client secret, service-account JSON, private signing key, or shared user session in `BuildConfig`, `NEXT_PUBLIC_*`, JavaScript, the APK, or a public repository.

If the user wants the online features to work without Vercel, define and document an independently deployable API service (for example Cloudflare Worker, a controlled VPS, or another Node-compatible host) only where required. The app shell must remain independent even when this API service is absent.

### 5.5 Current endpoint inventory and required disposition

Audit and classify these routes before removing them from the Android static build:

| Existing route | Current responsibility | Android target requirement |
|---|---|---|
| `/api/youtube/search` | Search through YouTube Data API / curated fallback | Use a typed YouTube API adapter: direct official API with a restricted public key or configured independent API service. |
| `/api/youtube/home` | Home/feed metadata | Use direct official API or configured API service; preserve regional/category behavior. |
| `/api/youtube/video/[videoId]` | Video metadata and curated fallback | Use the same API adapter; keep official IFrame Watch behavior. |
| `/api/youtube/categories` | Category metadata | Use official API adapter or static curated data where appropriate. |
| `/api/youtube/suggest` | Search suggestions | Use official API adapter or clearly identified local suggestions. |
| `/api/ytdlp-proxy` | Node.js CORS proxy with URL validation and optional access key | Do not call a missing local API. Use a separately configured trusted CORS proxy or a reviewed native networking design. Preserve SSRF protections on any server proxy. |
| `/api/downloader/inspect` | Server-side yt-dlp inspection, Node runtime | Use supported in-browser engine, a separately configured service, or show a clear unsupported message. Do not send requests to Vercel implicitly. |
| `/api/downloader/fetch` | Node filesystem/stream/ffmpeg download fallback | Use supported browser/native download pipeline or an explicitly configured independent service. Do not assume Node filesystem APIs exist in static WebView. |
| `/__/auth/*` rewrite | Firebase Auth helper path through Next/Vercel | Replace for Android with a supported Android auth flow or a verified Firebase-compatible local-origin flow. Keep current Web/PWA flow unchanged. |

The exact endpoint list may have changed. Search all `fetch('/api`, relative API URLs, server actions, route handlers, rewrites, and environment reads, and produce a complete report.

### 5.6 YouTube Data API and secrets

- The APK is inspectable. Any key embedded in it must be considered public.
- Do not move a server-only key into Kotlin/BuildConfig and describe it as secure.
- Prefer API key restrictions, quota monitoring, and a dedicated independent API service when server-only credentials are necessary.
- Do not log access tokens or API keys.
- Preserve clear error states for missing API configuration, quota exceeded, offline, and upstream failure.

### 5.7 Downloader / yt-dlp / proxy

The repository currently uses a browser-side yt-dlp-WASM/Pyodide/ffmpeg-WASM stack and may use `/api/ytdlp-proxy` or an external CORS proxy. The Web/PWA README describes a first-use engine download of approximately 43 MB; verify actual artifact sizes at implementation time.

The Android static build must explicitly decide how to package these large assets:

- **Default requirement:** no hidden dependency on Vercel for downloading the app's own runtime assets.
- Prefer bundling the required vendor engine files into the APK if license terms, Android WebView compatibility, and APK size are acceptable.
- If optional engine packs are too large, implement a first-party, version-pinned download manager that downloads them from a separately configured trusted release origin, verifies SHA-256 hashes, stores them in app-private storage, and clearly indicates that the feature is unavailable until the pack is installed.
- Do not silently fetch runtime files from Vercel.
- Provide build-size evidence before choosing a split-pack strategy.
- Make the engine's capability checks explicit. Android System WebView versions may differ in JSPI/WASM support; test actual supported devices.
- Use a supported native or independent service fallback only when explicitly configured. Do not disguise a network dependency as offline functionality.
- Preserve current source-policy guards. Do not expand the YouTube download or background extraction scope as part of this packaging task.
- Never attempt to bypass bot challenges, access controls, or YouTube policy restrictions.

## 6. Authentication strategy

The current web application uses Firebase Web Auth and has a Next.js/Vercel `/__/auth/*` rewrite for some redirect flows. That rewrite is not available in a static APK.

The implementation agent must:

1. Map every use of Firebase Auth, Google OAuth, access tokens, refresh/expiry handling, and the YouTube read-only scope.
2. Keep the current browser/PWA authentication path working.
3. Design an Android-specific adapter that does not depend on a Next.js rewrite or a Vercel callback.
4. Evaluate the currently supported official Android Credential Manager / Google Identity / Firebase Android Authentication flow and select the one compatible with the app's actual Firebase project and scopes.
5. Keep access tokens and refreshable credentials out of web storage, logs, URLs, analytics, and diagnostics.
6. Expose only the minimum required auth state/data through the native bridge.
7. Request only the currently approved least-privilege scopes; do not request broader account access.
8. Handle user cancellation, revoked permission, expired token, app process restart, and sign-out.
9. Keep Google read-only account data cached locally according to the existing local-first design; do not add a database sync.
10. Verify the app's package ID, signing certificate, Firebase Android app registration, OAuth client configuration, authorized domains, and consent screen.

Do not guess at OAuth redirect behavior from a browser. Validate the real sign-in and token-refresh flow on an Android device or emulator before marking it complete.

## 7. Android WebView local asset host

### 7.1 WebViewAssetLoader

Add/extend a dedicated local-assets WebView client using AndroidX WebKit `WebViewAssetLoader`.

Required behavior:

- Map the bundled `assets/www` directory to the app's local root origin.
- Call `assetLoader.shouldInterceptRequest(request.url)` from the WebView client's request interception callback.
- Preserve normal WebView handling for approved external subresources/iframes only when required by the documented feature set.
- Return local assets with correct MIME types and cache headers appropriate for versioned APK assets.
- Support nested routes and Next static files without requiring a server rewrite.
- Resolve missing local assets to a controlled local 404/fallback page; never silently redirect to Vercel.
- Distinguish main-frame navigation from sub-frame requests.
- Keep external main-frame navigation in Chrome Custom Tabs or another explicit external browser path.
- Keep the official YouTube iframe working only through the explicitly permitted embed frame behavior.

### 7.2 Security settings

Keep or strengthen these boundaries:

- JavaScript enabled only because the bundled application requires it.
- DOM storage enabled for local browser storage.
- Mixed content disabled.
- File access disabled.
- Content access disabled unless a separately documented SAF mechanism requires it.
- Universal file URL access disabled.
- TLS errors cancelled; never use `proceed()` on an SSL error.
- Only the exact local app origin is trusted for native bridge calls.
- External origins must never gain access to the native bridge.
- Verify main-frame origin and main-frame status for every native message.
- Validate message schema, message size, allowed command, and protocol version.
- Do not expose `addJavascriptInterface` with broad methods where the existing safer WebMessageListener/bridge design can be used.
- Do not enable remote debugging in release builds.
- Consider a restrictive Content Security Policy for the bundled HTML. Test it against official YouTube embeds, Firebase/auth flows, Workers, WASM, and media sources before enforcing it.

### 7.3 Native bridge origin transition

The current `OriginPolicy` is designed around configured remote HTTPS origins. Update it to support a local bundled mode without weakening security.

Required modes:

- `BUNDLED_LOCAL`: trust only `https://appassets.androidplatform.net` for the app and bridge.
- `REMOTE_DEBUG` (optional, debug builds only): trust a specifically configured HTTPS origin for development. It must be opt-in, visibly identified, and never the implicit release default.

Do not allow wildcard origins. Do not trust any host merely because it uses HTTPS.

## 8. Local storage, OPFS, and data migration

### 8.1 Local-first requirements

Continue to use local storage for user-specific data. Preserve the existing Dexie/IndexedDB database and schema as much as possible. Keep OPFS for media files only where the runtime supports it and its behavior is validated.

Create a capability report at runtime for:

- IndexedDB open/read/write.
- Dexie database migrations.
- OPFS availability and quota.
- Worker creation.
- WASM instantiation and required extensions.
- MediaSource/HLS support.
- Persistent storage request/result.

If OPFS is unsupported or unreliable on a target WebView, use a deliberate native file-storage adapter. Do not silently lose tracks or write incompatible fake OPFS URLs.

### 8.2 Origin migration is mandatory to address

Existing PWA data is stored under the deployed web origin. The APK's new local origin is a different origin. Browser storage is origin-scoped, so the APK must not assume that the old PWA IndexedDB, localStorage, or OPFS files will automatically appear in the APK.

Implement a versioned backup/restore path before retiring the remote-WebView APK:

- Add/export a user-initiated TM-Youtube backup from the existing Web/PWA app.
- Include supported metadata: playlists, library records, history, settings, and track metadata.
- Include local media files only when the user chooses to include them and the archive can be safely created within device/browser constraints.
- Use a documented archive manifest, schema version, per-file size, and SHA-256 checksum.
- Import through Android SAF into the bundled APK.
- Validate archive paths to prevent zip-slip/path traversal.
- Validate file types and maximum sizes.
- Make import resumable or transactional so an interrupted import does not corrupt existing library data.
- Resolve duplicate records deterministically.
- Report omitted/unsupported records to the user.
- Never export cookies, Firebase refresh tokens, OAuth access tokens, Keystore material, or secrets.
- Never auto-migrate cookies from the web vault into Android. The Android credential vault is separate and must be populated through its explicit native import flow.

If a full media archive is too large for one archive, implement separate metadata and media export/import steps and clearly show the user what was included.

### 8.3 Backup compatibility

Keep a migration/versioning policy:

- `backupSchemaVersion`
- `appDataSchemaVersion`
- export timestamp
- source app version
- checksums
- compatibility checks

Test restore into an empty install and merge into an existing install. Do not automatically delete existing user data after a partial import.

## 9. Android native playback and credential invariants

The packaging work must preserve the earlier approved Android design.

### 9.1 One playback owner

- `PlaybackPort` / player coordinator selects the active playback backend.
- When native Media3 is active, Media3 is authoritative for state, seek, queue traversal, repeat, shuffle, and current item.
- Do not independently traverse a second shuffled queue in JavaScript.
- The UI queue panel may show original/timeline order, but it must display shuffle status and not imply that the next item must be the next visible row.
- All controls route through the active playback port/native bridge.
- Do not directly call the old web `AudioPlaybackService` while Media3 owns playback.
- Define and test Previous behavior (restart current item vs move to previous item) consistently.

### 9.2 Notification

Use stock Media3 notification/session controls only:

- Previous
- Play/Pause
- Next

No custom notification action layout or additional notification actions in this implementation. Notification and lock-screen state must match Media3 session state.

### 9.3 Cookie Vault

- Android Keystore Vault is the only credential source inside the APK.
- Web/PWA Cookie Vault remains browser-only.
- User unlocks in Settings, never automatically during extraction.
- Native credential release to the extractor happens only after explicit unlock and only through the trusted local origin bridge.
- Keep released credentials in extractor memory only; do not persist them in React/Zustand, localStorage, IndexedDB, URLs, logs, analytics, or remote API payloads except the explicitly user-approved extraction network request path.
- Explain that JavaScript/WASM memory is not a hardware-isolated boundary and cannot be guaranteed securely zeroized.
- Lock, replace, delete, or auto-lock invalidates the extractor session and closes/reinitializes the engine so new extractions cannot reuse stale credentials.
- Do not claim auto-lock can retract cookies already sent to a proxy or revoke an already-started upstream stream.
- Any CORS proxy receiving the cookie is a trusted credential recipient and can see it. Surface this risk clearly.
- Keep cookie transfer size bounded. If the accepted cookie jar maximum exceeds the native bridge message maximum, use bounded chunks with sequence IDs, integrity checks, timeouts, and abort/cleanup; do not raise message limits without reason.
- Strengthen biometric protection by binding authentication to the Android Keystore cryptographic operation via `BiometricPrompt.CryptoObject` where supported. Do not state that a biometric prompt is cryptographically bound if the implementation only displays a prompt before a separate decrypt operation.

## 10. PWA service worker and app update model

The bundled APK is updated through APK/AAB releases, not through Vercel's web deployment.

- Keep the Web/PWA service worker for the browser/PWA target.
- Detect the native Android runtime and avoid registering a second service worker unless there is a demonstrated requirement. The APK already owns a versioned local asset bundle.
- Prevent stale service-worker caches from shadowing a newly installed APK bundle.
- Ensure local asset caching is versioned and cannot keep files from a previous incompatible release.
- Show the bundled app version and web bundle version in diagnostics/settings.
- If a bridge protocol version mismatch occurs, fail gracefully with a recovery message rather than issuing unsupported native commands.
- Provide a documented APK update mechanism (Google Play or user-installed signed APK). Do not implement silent self-updating outside platform policy.
- Do not remotely replace executable JavaScript in a way that defeats the purpose of a bundled, versioned APK unless this becomes a separately reviewed update architecture.

## 11. Android app flavors and configuration

Recommended build behavior:

- **Debug bundled:** local assets, verbose non-secret diagnostics, debug signing.
- **Release bundled:** local assets only, minified/shrunk native build, no remote shell fallback, production bridge policy.
- **Optional debug remote mode:** for development only, explicitly selected through a debug build property. Never use it by default in release.

Build properties may include:

```properties
TM_ANDROID_WEB_MODE=bundled
TM_API_BASE_URL=https://api.example.invalid
TM_ALLOWED_API_ORIGINS=https://api.example.invalid
```

These are examples, not production values. Do not commit private URLs or credentials. API origins must be validated as explicit HTTPS origins. Never accept arbitrary API hosts from a web message.

The `WEB_APP_ORIGIN` field should be removed, renamed, or repurposed so it cannot accidentally remain the release entry point. A release APK must start at the local appassets origin.

## 12. CI/CD and reproducible builds

### 12.1 Build workflow

Update `.github/workflows/android-apk.yml` to build the frontend before building the APK.

Required stages:

1. Checkout the exact commit.
2. Setup the currently pinned Node.js version used by the repository (observed `.nvmrc`/CI baseline is Node 22; verify).
3. Enable the selected package manager and install dependencies with the committed lockfile (`--frozen-lockfile` where supported).
4. Run vendor synchronization (yt-dlp runtime) in a deterministic way.
5. Run typecheck, lint, and unit tests as appropriate.
6. Build the Android static frontend with the staged static target.
7. Validate bundle manifest, route output, required runtime assets, and asset sizes.
8. Copy bundle into the Android assets directory.
9. Setup JDK 17 and Android SDK packages pinned by the current workflow.
10. Validate the Gradle Wrapper.
11. Run Android lint and unit tests.
12. Assemble Debug APK.
13. Upload APK and reports.
14. If release signing secrets exist, build signed APK/AAB separately.
15. Clean temporary signing materials.

Do not expose secrets in build logs. Do not put secrets in the static JS bundle.

### 12.2 Build provenance

Include a generated build-info resource with:

- Git commit SHA
- app version
- frontend bundle version
- Android native version
- bridge protocol version
- build timestamp
- API environment label (not credentials)

Provide a diagnostics screen or copyable diagnostics output with the above values and runtime capabilities. Exclude cookies, user account identifiers, access tokens, and private data.

### 12.3 Bundle-size gates

Report:

- static export uncompressed size
- largest 20 files
- WASM/vendor size total
- generated Android assets size
- debug APK size
- release APK/AAB size when available

Set an initial warning threshold based on measured current output; do not invent a small limit that forces removal of required runtime assets. Any material bundle-size increase must be explained. Do not claim the current 20.2 MB remote companion APK is the expected size of the bundled APK.

## 13. Testing strategy

### 13.1 Web/PWA regression tests

The normal Web/PWA build must still pass:

- install / build
- typecheck
- lint
- unit tests
- Next.js production build
- existing PWA functionality
- API route behavior
- Firebase Web Auth flow
- existing policy tests

Confirm that the Web/PWA still runs its current server API endpoints and is not accidentally compiled as static-only.

### 13.2 Android static-build tests

Add tests/assertions for:

- staged workspace excludes server-only API routes and secrets
- no root API URL is called from Android code without a configured adapter
- no app shell asset URL points to Vercel
- no unexpected external script is required to render the shell
- all statically required routes are generated or routed through a supported client-side strategy
- dynamic user identifiers are not treated as an enumerable static route set
- local fonts/images/icons load
- worker and WASM files resolve with correct MIME types
- package manifest checksums match copied assets
- missing assets produce an explicit build failure
- Windows build paths work

### 13.3 Kotlin / WebView tests

Add unit or Robolectric tests for:

- WebViewAssetLoader local path resolution
- local origin trust policy
- external main-frame navigation policy
- bridge origin and main-frame validation
- message protocol version/size validation
- asset MIME handling
- fallback/error behavior when an asset is missing
- no remote Vercel fallback in Release mode
- build-info and frontend/native version compatibility

### 13.4 End-to-end tests

Use an Android emulator where available and a physical Android device before release.

Required scenarios:

1. Fresh install, disable network, launch APK: home shell renders.
2. Disable network, navigate all local screens: no blank page or Vercel request.
3. Force-stop/relaunch offline: local shell still works.
4. Open and close Settings: local native settings work.
5. Create and read a playlist/history entry offline.
6. Import a local media file and play it offline.
7. Verify local media persistence after process death/restart.
8. Start a supported remote audio source with network, switch apps, lock screen, use notification controls.
9. Verify notification has only Previous, Play/Pause, Next.
10. Verify Media3 shuffle/repeat synchronization and queue panel semantics.
11. Verify YouTube Watch remains on the official iframe player and obeys the approved policy guard.
12. Verify Google sign-in and read-only account access if configured.
13. Verify API unavailable, offline, quota-exceeded, expired-auth, and unsupported-WebView states.
14. Import and restore a backup, including duplicate and interrupted import cases.
15. Verify APK has no dependency on Vercel for app shell rendering.
16. Verify cookies are never exported in backup or written to Web storage/logs.

### 13.5 Network independence proof

For a release candidate, use Android Studio Network Inspector, a proxy capture, or controlled DNS/network blocking to prove:

- The startup shell and local navigation do not request `tm-youtube.vercel.app`.
- Local fonts/CSS/JS are loaded from appassets.
- No Next.js server API route is assumed to exist locally.
- Only documented upstream/API/media/auth hosts receive network requests when their features are used.

Keep a test report or reproducible steps with the release artifacts. A successful `assembleDebug` alone is not proof of this requirement.

## 14. Phased implementation plan

Do the work in phases. Keep every phase buildable and testable. Do not merge half-complete changes into `main`.

### Phase 0 — Rebase and full dependency audit

- [ ] Fetch latest `main` and verify base commit.
- [ ] Create `feat/android-bundled-webview` from the audited/current `main`.
- [ ] Inspect all current routes, API calls, environment variables, Firebase auth, service worker registration, local storage, dynamic routes, workers, WASM, and media handling.
- [ ] Produce a route/API/dependency inventory in `docs/android-bundled-audit.md`.
- [ ] Classify each feature as local offline, online direct API, independent API service, native capability, or unsupported without a service.
- [ ] Measure current root production build and vendor engine sizes.
- [ ] Do not modify user-visible behavior in this phase.

**Exit criteria:** a complete inventory, baseline test results, and a written compatibility/risk list.

### Phase 1 — Static Android build proof of concept

- [ ] Build a minimal static export workspace without changing the root Web/PWA build.
- [ ] Exclude dynamic Next API handlers and server-only modules from the static workspace.
- [ ] Prove app root, representative nested route, client-side navigation, local fonts, images, and one Worker/WASM asset can be exported.
- [ ] Document unresolved static export incompatibilities.
- [ ] Measure output size and identify the largest assets.

**Exit criteria:** a reproducible Windows-compatible build script creates a valid static `out/` directory; normal Web/PWA build still passes.

### Phase 2 — Shared API/runtime ports

- [ ] Add or refactor typed runtime capability detection.
- [ ] Define typed API/service interfaces.
- [ ] Keep Web/PWA adapter pointed at existing Next.js routes.
- [ ] Add Android adapter with explicit API base configuration and supported direct official APIs.
- [ ] Remove Android-target calls to unimplemented same-origin `/api/*` routes.
- [ ] Provide clear unsupported/offline states where no provider is configured.
- [ ] Keep all server-only keys out of the APK.

**Exit criteria:** unit tests prove web and Android adapters are selected correctly; Web/PWA API behavior is unchanged; Android static bundle contains no implicit Vercel API dependency.

### Phase 3 — Frontend static export and asset packaging

- [ ] Complete all static export fixes.
- [ ] Implement deterministic build staging and atomic asset copy.
- [ ] Generate bundle manifest and size report.
- [ ] Ensure required CSS/JS/fonts/icons/worker/WASM resources are present.
- [ ] Implement route/path fallback resolution for static Next output.
- [ ] Make build fail if required static files are missing.

**Exit criteria:** static frontend starts from local files in a browser-like static host test and all required routes/assets resolve.

### Phase 4 — Android WebViewAssetLoader integration

- [ ] Add WebViewAssetLoader and local path handler.
- [ ] Load `https://appassets.androidplatform.net/` at startup.
- [ ] Update OriginPolicy for bundled mode and debug-only remote mode.
- [ ] Restrict native bridge to the exact local main-frame origin.
- [ ] Keep external links and allowed iframe behavior correct.
- [ ] Add local asset error UI; no silent Vercel fallback.
- [ ] Disable Web/PWA service-worker registration inside the APK unless tests justify it.

**Exit criteria:** app can launch and navigate its bundled frontend with Internet disabled; origin and bridge tests pass.

### Phase 5 — Auth and online-service integration

- [ ] Implement/verify Android Firebase/Google auth adapter without Next rewrites.
- [ ] Preserve browser Firebase Auth.
- [ ] Add independent API base configuration where needed.
- [ ] Verify YouTube API, external metadata, and media service behavior.
- [ ] Verify API keys, OAuth scopes, and quotas are restricted and correctly documented.
- [ ] Verify downloader capability/fallback behavior without Vercel.

**Exit criteria:** configured online features work through approved upstream/API routes; unconfigured features fail clearly without preventing offline app use.

### Phase 6 — Local data and migration

- [ ] Verify Dexie/IndexedDB and OPFS on supported Android System WebView versions.
- [ ] Implement storage capability detection and fallback where required.
- [ ] Add versioned web export and APK import.
- [ ] Add checksums, archive validation, path traversal protection, transaction/resume behavior, and duplicate policy.
- [ ] Exclude all credentials/tokens from backup.

**Exit criteria:** user can transfer supported local data and media from the previous PWA origin to the new APK origin without data loss in tested cases.

### Phase 7 — Native playback and Cookie Vault integration hardening

- [ ] Preserve Media3 as single playback owner while active.
- [ ] Synchronize queue/repeat/shuffle state through PlaybackPort/native bridge.
- [ ] Preserve standard Previous/Play-Pause/Next notification controls.
- [ ] Verify Android Keystore vault is the only APK credential source.
- [ ] Verify explicit Settings unlock and no prompt during extraction.
- [ ] Verify lock/delete/auto-lock invalidation.
- [ ] Verify no credential logs, backups, or JS storage persistence.

**Exit criteria:** tests cover native playback and vault lifecycle; real-device behavior matches the approved design.

### Phase 8 — CI, release packaging, and QA

- [ ] Update Android workflow to build static frontend before Gradle.
- [ ] Keep Web/PWA CI separate and green.
- [ ] Add emulator smoke tests where practical.
- [ ] Build debug APK and signed release APK/AAB when signing secrets are supplied.
- [ ] Perform the offline/network-independence tests.
- [ ] Complete physical-device QA and produce a concise release report.
- [ ] Update README and Android build documentation.

**Exit criteria:** all acceptance criteria below pass with attached CI and device evidence.

## 15. Acceptance criteria — definition of done

The task is complete only when all applicable statements are true:

### Bundling and startup

- [ ] Release APK contains the complete required frontend static bundle.
- [ ] Release APK starts from `https://appassets.androidplatform.net/` (or the documented local appassets path).
- [ ] No release startup code loads `https://tm-youtube.vercel.app`.
- [ ] Vercel outage does not prevent the app shell or local screens from rendering.
- [ ] No missing CSS/JS/fonts/icons/workers/WASM critical assets.
- [ ] Deep routes and back navigation work without a Next.js server.
- [ ] Missing bundle assets produce a visible error and do not silently load a remote website.

### Web/PWA preservation

- [ ] Normal Next.js Web/PWA production build remains server-capable.
- [ ] Existing Next.js Route Handlers continue to work on the Web/PWA deployment.
- [ ] Browser authentication and PWA behavior remain intact.
- [ ] Existing unit tests and source-policy tests pass.

### Online/offline behavior

- [ ] Core UI, settings, local library, history, playlist, and local-file playback work offline.
- [ ] Online-only features show accurate offline/unconfigured states.
- [ ] No Android feature silently calls an absent local Next API or a Vercel route.
- [ ] All remote API hosts are documented and configurable where appropriate.

### Security and data

- [ ] Native bridge trusts only the local app origin in release mode.
- [ ] No server-only API secret or OAuth client secret is inside the APK.
- [ ] No cookie or token appears in logs, analytics, backup archives, or Web storage.
- [ ] Web/PWA and Android Cookie Vaults remain separate.
- [ ] Local data migration is versioned, validated, and tested.

### Android native functionality

- [ ] Media3 ownership and state synchronization tests pass.
- [ ] Stock notification controls are Previous, Play/Pause, Next only.
- [ ] Cookie unlock is explicit in Settings.
- [ ] Android Keystore lifecycle tests pass.
- [ ] Physical device verifies background playback, lock screen, audio focus, Bluetooth/headset controls, and process restart as applicable.

### CI and release

- [ ] Web/PWA CI is green.
- [ ] Android frontend static build CI is green.
- [ ] Android lint and unit tests are green.
- [ ] Debug APK artifact is generated.
- [ ] Signed release APK/AAB is generated when valid signing secrets exist.
- [ ] APK size report is attached.
- [ ] Offline/network independence is demonstrated by a reproducible test.
- [ ] Real-device QA results are recorded; do not mark device tests complete if only Robolectric/CI was run.

## 16. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Next.js static export rejects dynamic APIs or server routes | Separate static staging target; preserve full web target; add route inventory and proof of concept first. |
| UI still fetches `/api/*` | Typed platform API ports; search/test for same-origin API calls in Android bundle. |
| Firebase redirect flow relies on Next rewrite | Dedicated Android auth adapter; preserve Web auth adapter. |
| APK origin changes and user data appears missing | Versioned export/import; do not assume browser origin storage is shared. |
| OPFS/WASM behavior differs by Android WebView version | Capability detection, device matrix, native storage fallback where needed. |
| APK becomes much larger because of yt-dlp/Pyodide/ffmpeg assets | Measure; bundle essential runtime by default; optionally use integrity-verified optional engine packs. |
| CORS proxy sees user-provided cookies | User consent, trusted proxy requirement, no logging, explicit warning, memory-only credential handling. |
| Local bridge trust is widened to allow remote origins | Separate bundled/release and debug remote policies; exact origin checks and tests. |
| Old service worker serves stale files | Do not use PWA SW as APK update mechanism; version and scope caches carefully. |
| AI changes root Next config and breaks Vercel | Separate target configs/build staging; run web CI after every phase. |
| Build passes but app still requires Vercel at runtime | Offline launch test and network capture are mandatory acceptance criteria. |

## 17. Explicit non-goals

Do not do the following as part of this implementation unless separately requested and reviewed:

- Rewrite the entire frontend in Jetpack Compose.
- Replace Next.js for the Web/PWA target.
- Add MongoDB, Firestore, or cloud synchronization of user history/library.
- Add a server-wide cookie vault or shared Google session.
- Restore the deleted `/api/ytdlp-cookies` route or server cookie environment variables.
- Bypass YouTube login challenges, bot checks, regional controls, or other restrictions.
- Remove `YOUTUBE_OFFICIAL_PLAYER_ONLY` or weaken policy guards.
- Enable YouTube extraction/download/background playback merely because a native APK exists.
- Add custom notification action layouts beyond the approved standard controls.
- Silently load the Vercel web app when local assets fail.
- Commit generated build output or secrets unless the repository's established release process explicitly requires an artifact.

## 18. Final instructions to the implementation AI

Work as a senior full-stack + Android engineer. Inspect the current code before editing; this document is the target architecture, not permission to assume the repository matches an old snapshot.

Implementation workflow:

1. Start from the newest `main` and create `feat/android-bundled-webview`.
2. Read this document fully and write the Phase 0 audit before making broad changes.
3. Prove static export in isolation before touching the existing web build.
4. Keep each phase small, buildable, and covered by tests.
5. Reuse existing ports, stores, bridge contracts, Kotlin services, and UI components where sound. Refactor only where a real runtime boundary requires it.
6. Do not delete or rewrite working Web/PWA API behavior to make Android compile.
7. Do not add fake implementations that return mock data while claiming online integration is complete.
8. When an online service is unconfigured, show a clear unavailable state and keep offline/local features functional.
9. Never put credentials or secrets in the frontend bundle, APK, BuildConfig, logs, diagnostics, backups, or Git.
10. Run all relevant commands and include actual output/status summaries in the implementation report.
11. Do not claim physical device QA, release signing, or network independence unless supported by real evidence.
12. Update `README.md`, `android/README.md`, and architecture decision records after implementation.
13. Finish with a report listing changed files, architecture choices, commands run, CI links, APK size, limitations, and any remaining manual device tests.

**Do not merge into `main` automatically.** Open a PR from `feat/android-bundled-webview` after all required CI checks pass and the offline startup acceptance criteria have evidence.

---

## 19. Reference material

### Repository references

- Latest audited commit: https://github.com/tuanmjnh/tm-youtube/commit/88c466bf9a903dec504cd4dfde2289a2b6e34aa5
- Android build workflow: https://github.com/tuanmjnh/tm-youtube/actions/runs/48944727872
- Android source: https://github.com/tuanmjnh/tm-youtube/tree/main/android
- Android README: https://github.com/tuanmjnh/tm-youtube/blob/main/android/README.md
- Root Next.js configuration: https://github.com/tuanmjnh/tm-youtube/blob/main/next.config.ts
- Root package manifest: https://github.com/tuanmjnh/tm-youtube/blob/main/package.json
- MainActivity: https://github.com/tuanmjnh/tm-youtube/blob/main/android/app/src/main/java/com/tmyoutube/companion/MainActivity.kt
- OriginPolicy: https://github.com/tuanmjnh/tm-youtube/blob/main/android/app/src/main/java/com/tmyoutube/companion/web/OriginPolicy.kt
- Next API routes: https://github.com/tuanmjnh/tm-youtube/tree/main/app/api
- yt-dlp proxy route: https://github.com/tuanmjnh/tm-youtube/blob/main/app/api/ytdlp-proxy/route.ts
- Downloader inspect route: https://github.com/tuanmjnh/tm-youtube/blob/main/app/api/downloader/inspect/route.ts
- Downloader fetch route: https://github.com/tuanmjnh/tm-youtube/blob/main/app/api/downloader/fetch/route.ts
- YouTube playback boundary ADR: https://github.com/tuanmjnh/tm-youtube/blob/main/docs/decisions/004-youtube-playback-boundary.md

### Official technical references

- Next.js 15 Static Exports: https://nextjs.org/docs/15/app/guides/static-exports
- Next.js 15 deployment options: https://nextjs.org/docs/15/app/getting-started/deploying
- Next.js Route Handlers and Middleware: https://nextjs.org/docs/15/app/getting-started/route-handlers-and-middleware
- AndroidX WebViewAssetLoader API reference: https://developer.android.com/reference/androidx/webkit/WebViewAssetLoader

The implementation agent should re-check the official documentation versions compatible with the repository's pinned dependencies before relying on an API or configuration option.
