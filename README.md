# TM Youtube

Local-first, Android-first installable PWA built with Next.js App Router, React, TypeScript, Tailwind CSS v4, Radix UI, Dexie, and OPFS.

## Architecture & Documentation

Full architectural specifications and UI design system guidelines live in [`/docs`](./docs):

- [`docs/TM-Media-PWA-Architecture-v1.md`](./docs/TM-Media-PWA-Architecture-v1.md)
- [`docs/TM-Media-PWA-UI-Design-System-v1.md`](./docs/TM-Media-PWA-UI-Design-System-v1.md)
- [`docs/TM-Youtube-Discovery-Music-Search-Downloader-Upgrade-v1.md`](./docs/TM-Youtube-Discovery-Music-Search-Downloader-Upgrade-v1.md)
- [`docs/decisions/001-initial-architecture-and-deployment.md`](./docs/decisions/001-initial-architecture-and-deployment.md)

## Development

### Local development (pnpm)

```bash
pnpm install
pnpm dev
```

### AI Studio / Default npm

```bash
npm install
npm run dev
```

### Quality checks

```bash
pnpm typecheck
pnpm lint
pnpm build
```

### Android companion APK

The APK bundles this frontend as a static export and serves it from `https://appassets.androidplatform.net`, so the app shell starts without a web server. Build it with `pnpm build:android:apk` from [`android/`](./android). YouTube metadata and search inside the APK need the non-secret `TM_API_BASE_URL` set while building the bundle; without it those screens show curated or empty data with a notice. A Windows machine needs JDK 17 and the Android SDK first; [`android/README.md`](./android/README.md#local-machine-prerequisites-windows) gives the install commands and `local.properties` setup. See [`docs/android-bundled-audit.md`](./docs/android-bundled-audit.md) for what is bundled and which online features still need an adapter.

## Environment Variables

Copy `.env.example` to `.env.local` and configure optional variables:

- `YOUTUBE_API_KEY`: Optional server-only YouTube Data API v3 key. Enables live data for `/api/youtube/search`, `/api/youtube/home`, `/api/youtube/video/[videoId]`, `/api/youtube/categories` and `/api/youtube/suggest`. Without it, every endpoint returns clearly labeled curated official embeds.
- `NEXT_PUBLIC_YOUTUBE_API_KEY`: Optional public browser API key (restricted in Google Cloud Console to YouTube Data API v3 and HTTP referrers). Never place OAuth client secrets in `NEXT_PUBLIC_*`.
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_APP_ID` (plus optional `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_OAUTH_CLIENT_ID`): Configure Firebase Web Auth via `.env.local` or deployment environment variables (see `.env.example`).

## Google Read-Only & Cross-Platform PWA Setup

- **Firebase Auth + `/__/auth/*` Reverse Proxy**: Configured in `next.config.ts` (using `NEXT_PUBLIC_FIREBASE_PROJECT_ID`) and `vercel.json` so iOS Safari (16.1+ ITP) and PWA standalone mode complete `signInWithRedirect` cleanly on the primary origin without third-party cookie failures. Desktop browsers use pop-up sign-in.
- **Google Cloud / Firebase Console Setup**:
  1. Enable **YouTube Data API v3** in Google Cloud Console for your Firebase project and set the `NEXT_PUBLIC_FIREBASE_*` variables in `.env.local` (or hosting env).
  2. Configure the OAuth consent screen (`youtube.readonly` scope only).
  3. Add your deployed/preview domain to **Firebase Console → Authentication → Settings → Authorized domains** and register `https://<your-domain>/__/auth/handler` as an authorized redirect URI in Google Cloud Console.
- **Local-First Boundaries**: OAuth access tokens remain strictly in-memory (`expires_in` tracked, invalidated on reload/401); zero user/YouTube records are stored in Firestore (`firestore.rules` denies all reads/writes). Synced Channel, Subscriptions, and Playlists are cached locally per account `sub` inside Dexie (`tm_youtube_media_db`).

## YouTube scope

- `/` is the YouTube surface: a regional popular feed, category chips, autocomplete with local recent searches, paginated search (`/?q=…`), saved links and continue-watching. The separate `/youtube` discovery route is gone.
- **Watch** opens `/youtube/watch/[videoId]` in the official IFrame player.
- **Listen** uses `@project516/yt-dlp-wasm` in the browser to resolve an audio-only stream URL, then hands that source to the unified player. Progressive audio streams directly; HLS audio uses the dedicated HLS audio adapter. It does not save the media bytes to OPFS or create a download job. Needs JSPI (Chrome 137+, Firefox 153+, Safari 27+); the ~43 MB engine downloads on first use.
- `/music` and `/music/podcasts` were removed; the Library (`/library`) holds audio, playlists and history. See `docs/decisions/003-youtube-client-side-listening.md`.
- `/downloads` accepts 1000+ sites, including YouTube: yt-dlp runs in the tab (Pyodide + ffmpeg.wasm in a Worker, needs JSPI) and writes straight into OPFS. The server routes `/api/downloader/{inspect,fetch}` are the fallback for browsers without JSPI; the in-tab engine reaches the network through `/api/ytdlp-proxy` (same-origin, SSRF-guarded) or a Cloudflare Worker you host. YouTube downloads from a flagged proxy IP can still hit the bot check — import your own cookies in Settings → Providers to use your session in the in-tab engine.

## Downloader setup

`pnpm install` runs `scripts/sync-ytdlp-vendor.mjs`, which copies the yt-dlp-wasm browser runtime into `public/vendor/` (git-ignored). Re-run it with `pnpm sync:ytdlp` after upgrading the package.

Optional, to keep proxying off this server: set `NEXT_PUBLIC_YTDLP_PROXY_URL` (and `NEXT_PUBLIC_YTDLP_PROXY_KEY` if the proxy requires it). The key is public - it ships in the page - so only use a rotateable value.

YouTube may challenge extraction requests from cloud/datacenter proxy IPs with "Sign in to confirm you're not a bot". The in-browser engine makes upstream requests through its configured CORS proxy, so the upstream service sees that proxy's IP. The `yt-dlp-wasm` project documents that YouTube often refuses Cloudflare Worker/datacenter IPs and recommends a trusted proxy hosted on a home network for this specific limitation. This is not guaranteed to remove every YouTube challenge.

TM-Youtube deliberately does **not** distribute a shared Google session cookie jar to browsers. Do not add `YOUTUBE_COOKIES`, `YOUTUBE_COOKIES_B64`, a cookie-export endpoint, or automated session-renewal jobs. A CORS proxy access key compiled into `NEXT_PUBLIC_*` is visible to visitors and is not a secret; enforce access control at the proxy itself. When YouTube challenges a request, show the official-player fallback instead of attempting to bypass the challenge.

To use your own signed-in session, **Settings → Providers → YouTube Authentication** accepts a Netscape `cookies.txt` you export yourself. The file is validated and filtered to YouTube/Google domains locally, kept in memory for the session by default, and only optionally saved on this device as AES-GCM ciphertext plus a non-extractable browser key. The decrypted jar is passed to the in-tab `yt-dlp-wasm` engine and is never sent to this server, logged, or included in diagnostics. Those cookies still travel through the same-origin CORS proxy to YouTube, so the proxy operator can see the session; it is opt-in per user, not a shared jar, and it does not guarantee a fix when YouTube flags the proxy IP.

## Deployment & CI/CD

Pre-configured deployment files:

- **Vercel**: `vercel.json`
- **Netlify**: `netlify.toml`
- **Cloudflare**: `wrangler.toml` & `public/_headers`
- **GitHub Actions CI/CD**: `.github/workflows/ci-cd.yml` (set repository variable `DEPLOY_TARGET` to `vercel`, `netlify`, or `cloudflare` and configure the corresponding secrets).
