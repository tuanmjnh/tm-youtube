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
- **Listen** runs entirely in the browser: `@project516/yt-dlp-wasm` extracts an audio-only stream, the bytes go to OPFS and become a local `trk_yt_<videoId>` track played by the global player. A second Listen replays from OPFS without extracting again. Needs JSPI (Chrome 137+, Firefox 153+, Safari 27+); the ~43 MB engine downloads on first use.
- `/music` and `/music/podcasts` were removed; the Library (`/library`) holds audio, playlists and history. See `docs/decisions/003-youtube-client-side-listening.md`.
- `/downloads` accepts 1000+ other sites: yt-dlp runs in the tab (Pyodide + ffmpeg.wasm in a Worker, needs JSPI) and writes straight into OPFS. The server routes `/api/downloader/{inspect,fetch}` are the fallback for browsers without JSPI; the in-tab engine reaches the network through `/api/ytdlp-proxy` (same-origin, SSRF-guarded) or a Cloudflare Worker you host. YouTube links stay out of this queue.

## Downloader setup

`pnpm install` runs `scripts/sync-ytdlp-vendor.mjs`, which copies the yt-dlp-wasm browser runtime into `public/vendor/` (git-ignored). Re-run it with `pnpm sync:ytdlp` after upgrading the package.

Optional, to keep proxying off this server: set `NEXT_PUBLIC_YTDLP_PROXY_URL` (and `NEXT_PUBLIC_YTDLP_PROXY_KEY` if the proxy requires it). The key is public - it ships in the page - so only use a rotateable value.

On a hosted deployment the proxy's IP is a datacenter IP and YouTube answers "Sign in to confirm you're not a bot". Fix it by setting `YOUTUBE_COOKIES` to a Netscape `cookies.txt` exported from a signed-in YouTube session (or `YOUTUBE_COOKIES_B64` with the same text base64-encoded). The server-side extractor reads the env directly; the in-browser engine fetches it once from `/api/ytdlp-cookies` and passes it to yt-dlp as `cookiefile`, so nothing else needs changing. Cookies expire after weeks to months - re-export when the error returns.

> Those cookies are readable by anything that can load the app. Only enable this on a private deployment (Vercel Deployment Protection, a password, or a personal domain). A residential proxy (`NEXT_PUBLIC_YTDLP_PROXY_URL`) is the alternative that keeps credentials off the client.

## Deployment & CI/CD

Pre-configured deployment files:

- **Vercel**: `vercel.json`
- **Netlify**: `netlify.toml`
- **Cloudflare**: `wrangler.toml` & `public/_headers`
- **GitHub Actions CI/CD**: `.github/workflows/ci-cd.yml` (set repository variable `DEPLOY_TARGET` to `vercel`, `netlify`, or `cloudflare` and configure the corresponding secrets).
