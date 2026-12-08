# TM Youtube

Local-first, Android-first installable PWA built with Next.js App Router, React, TypeScript, Tailwind CSS v4, Radix UI, Dexie, and OPFS.

## Architecture & Documentation

Full architectural specifications and UI design system guidelines live in [`/docs`](./docs):

- [`docs/TM-Media-PWA-Architecture-v1.md`](./docs/TM-Media-PWA-Architecture-v1.md)
- [`docs/TM-Media-PWA-UI-Design-System-v1.md`](./docs/TM-Media-PWA-UI-Design-System-v1.md)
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

- `YOUTUBE_API_KEY`: Optional server-only YouTube Data API v3 key for live search via `/api/youtube/search`.

## Deployment & CI/CD

Pre-configured deployment files:

- **Vercel**: `vercel.json`
- **Netlify**: `netlify.toml`
- **Cloudflare**: `wrangler.toml` & `public/_headers`
- **GitHub Actions CI/CD**: `.github/workflows/ci-cd.yml` (set repository variable `DEPLOY_TARGET` to `vercel`, `netlify`, or `cloudflare` and configure the corresponding secrets).
