# Architecture Decision Record 001: Initial Web PWA & Deployment Setup

## Context
`tm-youtube` is an Android-first installable PWA built with Next.js App Router, React, TypeScript, Tailwind CSS v4, and Radix UI primitives, following `TM-Media-PWA-Architecture-v1.md` and `TM-Media-PWA-UI-Design-System-v1.md`.

## Decisions
1. **Strict Module Isolation**:
   - YouTube viewing (`modules/youtube`) uses only the official YouTube IFrame Player API and optional YouTube Data API v3 BFF (`/api/youtube/search`). *(Superseded in part by [ADR 003](./003-youtube-client-side-listening.md): YouTube now has a client-side Listen path.)*
   - A hard `YouTubePolicyGuard` prevents YouTube URLs from entering the Music audio pipeline or generic Downloader.
   - Music (`modules/music`) uses a persistent singleton `HTMLAudioElement` mounted in root client layout with Media Session API support.
   - Downloader (`modules/downloader`) uses provider adapters (`direct-http`, `rss-podcast`, `hls`) and streams directly into OPFS with resumable IndexedDB job metadata.
2. **UI & Design System**:
   - Compact, balanced controls with `--radius: 6px` globally in `app/globals.css`.
   - `Plus Jakarta Sans`, `DM Sans`, and `JetBrains Mono` loaded via `next/font/google`.
   - Full-height flex containers using `min-h-0` and sleek thin custom scrollbars.
3. **Dual Package Manager & Multi-Platform Deployment**:
   - Compatible with `npm` (AI Studio default) and `pnpm` (local dev via `.npmrc`).
   - Pre-configured for Vercel (`vercel.json`), Netlify (`netlify.toml`), Cloudflare (`wrangler.toml`, `public/_headers`), and automated GitHub Actions CI/CD (`.github/workflows/ci-cd.yml`).
