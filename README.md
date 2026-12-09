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

Copy `.env.example` to `.env.local` and configure optional server-side variables:

- `YOUTUBE_API_KEY`: Optional server-only YouTube Data API v3 key. Enables live data for `/api/youtube/search`, `/api/youtube/home`, `/api/youtube/video/[videoId]`, `/api/youtube/categories` and `/api/youtube/suggest`. Without it, every endpoint returns clearly labeled curated official embeds.

## YouTube scope

- `/` is the YouTube surface: a regional popular feed, category chips, autocomplete with local recent searches, paginated search (`/?q=…`), saved links and continue-watching. The separate `/youtube` discovery route is gone.
- **Watch** opens `/youtube/watch/[videoId]` in the official IFrame player.
- **Listen** runs entirely in the browser: `@project516/yt-dlp-wasm` extracts an audio-only stream, the bytes go to OPFS and become a local `trk_yt_<videoId>` track played by the global player. A second Listen replays from OPFS without extracting again. Needs JSPI (Chrome 137+, Firefox 153+, Safari 27+); the ~43 MB engine downloads on first use.
- `/music` and `/music/podcasts` were removed; the Library (`/library`) holds audio, playlists and history. See `docs/decisions/003-youtube-client-side-listening.md`.
- `/downloads` accepts 1000+ other sites: yt-dlp runs in the tab (Pyodide + ffmpeg.wasm in a Worker, needs JSPI) and writes straight into OPFS. The server routes `/api/downloader/{inspect,fetch}` are the fallback for browsers without JSPI; the in-tab engine reaches the network through `/api/ytdlp-proxy` (same-origin, SSRF-guarded) or a Cloudflare Worker you host. YouTube links stay out of this queue.

## Downloader setup

`pnpm install` runs `scripts/sync-ytdlp-vendor.mjs`, which copies the yt-dlp-wasm browser runtime into `public/vendor/` (git-ignored). Re-run it with `pnpm sync:ytdlp` after upgrading the package.

Optional, to keep proxying off this server: set `NEXT_PUBLIC_YTDLP_PROXY_URL` (and `NEXT_PUBLIC_YTDLP_PROXY_KEY` if the proxy requires it). The key is public — it ships in the page — so only use a rotateable value.

## Deployment & CI/CD

Pre-configured deployment files:

- **Vercel**: `vercel.json`
- **Netlify**: `netlify.toml`
- **Cloudflare**: `wrangler.toml` & `public/_headers`
- **GitHub Actions CI/CD**: `.github/workflows/ci-cd.yml` (set repository variable `DEPLOY_TARGET` to `vercel`, `netlify`, or `cloudflare` and configure the corresponding secrets).
