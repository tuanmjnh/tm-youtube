# Playback & WASM Architecture v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the shipped client-first yt-dlp/OPFS pipeline honest and verifiable: fail loudly when the WASM runtime is missing or the server runtime is too old to run the extractor, refuse client downloads that exceed this device's memory ceiling, stop offering a "pause" that restarts from zero, and finish the official-YouTube exits without touching working Music/Downloads playback.

**Architecture:** No new subsystems. Each task is a small additive change to code that already runs: `scripts/sync-ytdlp-vendor.mjs` gains a `--strict` verification mode used by CI, `/api/health` reports server runtime facts, `transferManager` gains one size/engine decision function plus a `switchJobToServer` helper, `getDownloadJobCapabilities` stops claiming pause for client jobs, Settings gains a read-only engine badge. The YouTube audio-extraction boundary stays as shipped (owner decision) and is recorded in an ADR instead of being silently changed.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript 5.9, Dexie 4, Tailwind v4, Vitest 5 (node env, no fake IndexedDB), pnpm, `@project516/yt-dlp-wasm` 0.8.0 (Pyodide + ffmpeg.wasm, JSPI).

**Spec:** `docs/TM-Youtube-Playback-WASM-Architecture-Review-v2.md` (§4.2, §4.4, §9 P1/P2, §10 Phase A–C, §11). Supporting: `docs/TM-Media-PWA-Architecture-v1.md` (§2 boundaries, §8 transfer).

## Global Constraints

- Browser engine stays lazy: never import `/vendor/yt-dlp-wasm/*` into the app shell or a server bundle. Only `modules/downloader/extractors/ytDlpClient.ts` may dynamic-import it.
- Do **not** re-introduce direct streaming of YouTube media URLs into `AudioPlaybackService`. OPFS-file playback only (`sourceType: 'opfs-file'`).
- Additive changes only. Do not delete or restructure working Music/Downloads/OPFS code.
- YouTube audio extraction stays enabled (owner decision, 2026-12-08). Record it in `docs/decisions/002-youtube-audio-extraction-tradeoff.md`; do not change `policyRegistry.ts` or `tests/downloader-policies.test.ts:13-18`.
- Node: CI pins `26`. Root `engines.node` stays `>=20.0.0` so install still works on Node 20/22; the dependency's `>=25` requirement for the server extractor is surfaced at runtime by `/api/health` rather than an install-time hard failure.
- Vendor files required after `pnpm install`: `public/vendor/yt-dlp-wasm/{src/browser.mjs, src/worker.mjs, dist/wheel.json, dist/<whl named in wheel.json>}`.
- No new runtime dependencies. No Playwright (owner decision: unit tests + health endpoint).
- Every task leaves `pnpm typecheck`, `pnpm lint`, `pnpm test` green.

## Review Focus

- A build without `public/vendor/` (gitignored) still loads the UI and silently uses the server route, so the client engine is never exercised. Expected: CI fails and names the missing file. Task 1.
- A deploy on Node 20/22 runs the server extractor against a package declaring `>=25`, giving confusing 502s. Expected: `/api/health` reports `serverExtractorSupported: false`. Task 2.
- A 2-hour video on a 4 GB phone with the client engine buffers the whole file before OPFS and kills the tab. Expected: the job downgrades to the server route before downloading. Task 3.
- "Pause" on a client job looks successful, then resume restarts at byte 0 (yt-dlp-wasm has no abort). Expected: no pause offered. Task 4.
- Settings shows capability probes but never whether the engine actually loaded. Expected: one badge with `unsupported | idle | ready | failed`. Task 5.
- A user looking for background/audio playback has no exit from a search result. Expected: a "YouTube Music" action per row. Task 6.
- Deleting a download leaves a `playlistItems` row pointing at a deleted `trk_<jobId>`. Expected: row removed with the track. Task 7.

## Coverage (spec §→task)

| Spec | Item | Task |
|---|---|---|
| §4.4 | Vendor/runtime assets verified after build | 1 |
| §4.2 | Node.js version mismatch | 2 |
| §9 P0 WASM smoke | engine real state, not silent fallback | 1, 2, 5 |
| §9 P1 memory | size ceiling before the buffer | 3 |
| §9 P1 memory | no false pause/cancel success | 4 |
| §9 P1 memory | interrupted state tells the truth about resume | 4 |
| §9 P2 UX | YouTube Music exit from search | 6 |
| §8 | Downloaded audio stays consistent with the library | 7 |
| §5 / §9 P0 policy | Boundary decision recorded, code untouched | 8 |

**Deliberately out of scope** (owner asked for the smallest honest slice; say so if asked for them next): Playwright browser smoke test (§9 P0 replaced by 1+2+5), YouTube Data API quota/`YOUTUBE_QUOTA_EXCEEDED` UI (§9 P1), iframe persistence across route changes (§6.2), background OPFS audio on Android PWA (§6.3), job retention, Phase D broad-downloader scaling.

---

### Task 1: Verify the vendored WASM runtime instead of warning

**Files:**
- Modify: `scripts/sync-ytdlp-vendor.mjs`
- Create: `tests/ytdlp-vendor-runtime.test.ts`
- Modify: `.github/workflows/ci-cd.yml` (quality job, after "Install dependencies")

**Interfaces:**
- Produces: `node scripts/sync-ytdlp-vendor.mjs --strict` → exit `0` and a line containing `runtime verified` when all required files exist; exit `1` with one `missing: <path>` line per absent file otherwise. Without `--strict` behavior is unchanged (warn + exit 0).

- [ ] **Step 1: Write the failing test**

```ts
// tests/ytdlp-vendor-runtime.test.ts
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'public', 'vendor', 'yt-dlp-wasm');

describe('vendored yt-dlp-wasm runtime', () => {
  it('passes the strict check and ships every file the worker imports', () => {
    const out = execFileSync(process.execPath, ['scripts/sync-ytdlp-vendor.mjs', '--strict'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(out).toContain('runtime verified');

    for (const rel of ['src/browser.mjs', 'src/worker.mjs', 'dist/wheel.json']) {
      expect(fs.existsSync(path.join(vendor, ...rel.split('/'))), rel).toBe(true);
    }
    const wheel = JSON.parse(fs.readFileSync(path.join(vendor, 'dist', 'wheel.json'), 'utf8')) as {
      wheel: string;
    };
    expect(fs.existsSync(path.join(vendor, 'dist', wheel.wheel)), wheel.wheel).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/ytdlp-vendor-runtime.test.ts`
Expected: FAIL — the script ignores `--strict`, so the output has no `runtime verified`.

- [ ] **Step 3: Implement `--strict`**

At the top of `scripts/sync-ytdlp-vendor.mjs` (after the imports):

```js
const strict = process.argv.includes('--strict');
```

Make the existing `catch` strict-aware:

```js
} catch (err) {
  // A missing package must not break `pnpm install`; downloads then use the server route.
  console.warn(`yt-dlp-wasm runtime not copied (${err.message})`);
  process.exit(strict ? 1 : 0);
}
```

Replace the final log line with a verification pass:

```js
// worker.mjs reads ../dist/wheel.json, which names the .whl it unpacks.
const missing = [];
let wheel = null;
try {
  wheel = JSON.parse(await fs.readFile(path.join(OUT, 'dist', 'wheel.json'), 'utf8')).wheel;
} catch {
  // reported below with the other missing files
}
for (const rel of ['src/browser.mjs', 'src/worker.mjs', 'dist/wheel.json', ...(wheel ? [`dist/${wheel}`] : [])]) {
  await fs.access(path.join(OUT, ...rel.split('/'))).catch(() => missing.push(rel));
}

const { version } = JSON.parse(await fs.readFile(path.join(PKG, 'package.json'), 'utf8'));
if (missing.length === 0) {
  console.log(`yt-dlp-wasm ${version} runtime copied to ${OUT} (runtime verified)`);
} else if (strict) {
  for (const rel of missing) console.error(`missing: ${rel}`);
  process.exit(1);
} else {
  console.warn(`yt-dlp-wasm ${version} runtime copied to ${OUT} (incomplete: ${missing.join(', ')})`);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test tests/ytdlp-vendor-runtime.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Add the CI gate**

In `.github/workflows/ci-cd.yml`, in the quality job between "Install dependencies" and "Run TypeScript typecheck":

```yaml
      - name: Verify vendored WASM runtime
        run: pnpm run sync:ytdlp -- --strict
```

(`--` is required: pnpm otherwise treats `--strict` as its own flag.)

- [ ] **Step 6: Commit**

```bash
git add scripts/sync-ytdlp-vendor.mjs tests/ytdlp-vendor-runtime.test.ts .github/workflows/ci-cd.yml
git commit -m "chore: fail CI when the yt-dlp-wasm vendor runtime is missing"
```

---

### Task 2: Pin Node 26 and report server runtime facts

**Files:**
- Create: `.nvmrc`
- Create: `modules/downloader/workers/vendorRuntime.ts`
- Create: `tests/vendor-runtime.test.ts`
- Modify: `app/api/health/route.ts`
- Modify: `.github/workflows/ci-cd.yml` (all `node-version: 20` → `26`)

**Interfaces:**
- Produces: `checkVendorRuntime(rootDir?: string): { available: boolean; missing: string[] }` (missing paths are repo-relative, POSIX-style). `/api/health` adds `runtime: { nodeVersion, nodeMajor, serverExtractorSupported, vendorRuntimeAvailable, missingVendorFiles }`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/vendor-runtime.test.ts
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkVendorRuntime } from '@/modules/downloader/workers/vendorRuntime';

describe('checkVendorRuntime', () => {
  it('lists missing runtime files instead of throwing', async () => {
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'tm-vendor-'));
    const result = checkVendorRuntime(empty);
    expect(result.available).toBe(false);
    expect(result.missing).toContain('public/vendor/yt-dlp-wasm/src/browser.mjs');
    expect(result.missing).toContain('public/vendor/yt-dlp-wasm/src/worker.mjs');
  });

  it('is available in this repo after postinstall', () => {
    const result = checkVendorRuntime();
    expect(result.available).toBe(true);
    expect(result.missing).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/vendor-runtime.test.ts`
Expected: FAIL — "Cannot find module '@/modules/downloader/workers/vendorRuntime'".

- [ ] **Step 3: Create `modules/downloader/workers/vendorRuntime.ts`**

```ts
// modules/downloader/workers/vendorRuntime.ts
import fs from 'node:fs';
import path from 'node:path';

const REQUIRED = [
  'public/vendor/yt-dlp-wasm/src/browser.mjs',
  'public/vendor/yt-dlp-wasm/src/worker.mjs',
  'public/vendor/yt-dlp-wasm/dist/wheel.json',
];

/** Presence check only: test-running the worker means downloading ~43 MB of Pyodide. */
export function checkVendorRuntime(rootDir = process.cwd()): { available: boolean; missing: string[] } {
  try {
    const missing = REQUIRED.filter((rel) => !fs.existsSync(path.join(rootDir, ...rel.split('/'))));
    return { available: missing.length === 0, missing };
  } catch {
    // No real filesystem (Cloudflare unenv): report missing instead of failing the request.
    return { available: false, missing: REQUIRED };
  }
}
```

`shortcut: on a runtime without node:fs this reads false even when public/vendor is served — acceptable while Vercel/Node is the deploy target; revisit if Cloudflare becomes primary.`

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test tests/vendor-runtime.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Extend `/api/health`**

`app/api/health/route.ts` becomes:

```ts
import { NextResponse } from 'next/server';
import { checkVendorRuntime } from '@/modules/downloader/workers/vendorRuntime';

export async function GET() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const vendor = checkVendorRuntime();
  return NextResponse.json({
    ok: true,
    app: 'tm-youtube',
    timestamp: new Date().toISOString(),
    capabilities: {
      youtubeDataApiConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    },
    runtime: {
      nodeVersion: process.version,
      nodeMajor,
      // @project516/yt-dlp-wasm's Node entry declares engines.node >= 25.
      serverExtractorSupported: nodeMajor >= 25,
      vendorRuntimeAvailable: vendor.available,
      missingVendorFiles: vendor.missing,
    },
  });
}
```

- [ ] **Step 6: Pin Node 26**

- Create `.nvmrc` containing `26`.
- In `.github/workflows/ci-cd.yml`, change every `node-version: 20` to `node-version: 26` (4 occurrences: quality, deploy-vercel, deploy-netlify, deploy-cloudflare).
- Risk to watch on the first run: `@types/node` is pinned `^20` and Next 15 / OpenNext were not tested on 26 by us. If typecheck or the Cloudflare build breaks, drop only the deploy jobs back to `22` and keep `quality` on `26`; report that instead of widening this task.

- [ ] **Step 7: Verify**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Then `curl http://localhost:5003/api/health` — on this machine (Node 24) `runtime.serverExtractorSupported` is `false`; that is the correct answer, not a bug.

- [ ] **Step 8: Commit**

```bash
git add .nvmrc modules/downloader/workers/vendorRuntime.ts app/api/health/route.ts tests/vendor-runtime.test.ts .github/workflows/ci-cd.yml
git commit -m "feat: pin Node 26 in CI and report server runtime in /api/health"
```

---

### Task 3: Route oversized client-engine downloads to the server

**Files:**
- Modify: `modules/downloader/transfer/transferManager.ts` (imports, new exports near `shouldFallbackToServer:241`, guard in `runClientYtDlpTransfer:290`, `catch` block `:354-368`)
- Create: `tests/client-engine-guard.test.ts`

**Interfaces:**
- Consumes: `evaluateTranscodeGuardrail`, `detectRuntimeCapabilities`, `RuntimeCapabilities` from `../workers/extractorCapabilities`.
- Produces: `shouldRunClientTransfer(job: Pick<DownloadJobRecord, 'totalBytes'>, capabilities: RuntimeCapabilities): { run: boolean; maxAllowedMb: number; reason?: string }`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/client-engine-guard.test.ts
import { describe, expect, it } from 'vitest';
import { shouldRunClientTransfer } from '@/modules/downloader/transfer/transferManager';
import type { RuntimeCapabilities } from '@/modules/downloader/workers/extractorCapabilities';

const lowMemory: RuntimeCapabilities = {
  hasWebWorker: true,
  hasJspi: true,
  hasOpfs: true,
  hasSharedArrayBuffer: true,
  deviceMemoryGb: 4,
  recommendedMaxWasmSizeMb: 128,
  recommendedMaxConcurrentWorkers: 1,
  isLowMemoryDevice: true,
};

const desktop: RuntimeCapabilities = {
  ...lowMemory,
  deviceMemoryGb: 16,
  recommendedMaxWasmSizeMb: 512,
  isLowMemoryDevice: false,
};

const MB = 1024 * 1024;

describe('shouldRunClientTransfer', () => {
  it('blocks a 300 MB client download on a 4 GB phone', () => {
    const result = shouldRunClientTransfer({ totalBytes: 300 * MB }, lowMemory);
    expect(result.run).toBe(false);
    expect(result.maxAllowedMb).toBe(128);
    expect(result.reason).toContain('128');
  });

  it('allows the same file on a desktop ceiling', () => {
    expect(shouldRunClientTransfer({ totalBytes: 300 * MB }, desktop).run).toBe(true);
  });

  it('allows unknown-size sources; the extractor decides', () => {
    expect(shouldRunClientTransfer({}, lowMemory).run).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/client-engine-guard.test.ts`
Expected: FAIL — `shouldRunClientTransfer` is not exported.

- [ ] **Step 3: Implement**

Add the import at the top of `transferManager.ts`:

```ts
import {
  detectRuntimeCapabilities,
  evaluateTranscodeGuardrail,
  type RuntimeCapabilities,
} from '../workers/extractorCapabilities';
```

Next to `shouldFallbackToServer`:

```ts
/**
 * yt-dlp-wasm returns the finished file as one buffer before OPFS sees it, so an
 * oversized client job is an OOM risk; those jobs go to the server route instead.
 */
export function shouldRunClientTransfer(
  job: Pick<DownloadJobRecord, 'totalBytes'>,
  capabilities: RuntimeCapabilities
): { run: boolean; maxAllowedMb: number; reason?: string } {
  const guard = evaluateTranscodeGuardrail({
    estimatedBytes: job.totalBytes ?? 0,
    capabilities,
  });
  return {
    run: guard.allowed,
    maxAllowedMb: guard.maxAllowedMb,
    // The shared guardrail's reason is about exporting from OPFS; here we downgrade instead.
    reason: guard.allowed
      ? undefined
      : `File is larger than this device's ${guard.maxAllowedMb} MB in-browser limit; using the server instead.`,
  };
}
```

Extract the duplicated downgrade into one helper (a client job's `sourceUrl` **is** the canonical URL, see `createDownloadJob:148-153`):

```ts
/** A client job's sourceUrl is the canonical URL; the server route needs its own query form. */
async function switchJobToServer(job: DownloadJobRecord) {
  await db.downloadJobs.update(job.id, {
    engine: 'server',
    sourceUrl: `/api/downloader/fetch?url=${encodeURIComponent(job.sourceUrl)}&format=${encodeURIComponent(job.formatId)}`,
    resumeData: { acceptsRanges: false, nextByteOffset: 0 },
    updatedAt: Date.now(),
  });
}
```

In `runClientYtDlpTransfer`, right after the `isOpfsSupported()` early return and before `const controller = new AbortController()` (both routes write to OPFS, so that check stays first, and the early return then owns no controller):

```ts
  const guard = shouldRunClientTransfer(job, detectRuntimeCapabilities());
  if (!guard.run) {
    await switchJobToServer(job);
    const downgraded = await db.downloadJobs.get(job.id).catch(() => undefined);
    if (downgraded) void runProgressiveTransfer(downgraded);
    return;
  }
```

Replace the `catch` block's inline `db.downloadJobs.update(...)` with `await switchJobToServer(job);` (keep `fallbackToServer = true`).

`shortcut: the guard is only as good as the extractor's size hint — YouTube rarely reports filesize for the merged best format, so those jobs still run in-tab and rely on the catch-block fallback; extend to a duration×bitrate estimate if OOM reports appear.`

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test tests/client-engine-guard.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Manual check**

On `http://localhost:5003/downloads`, with device emulation forcing a 4 GB `deviceMemory`, start a YouTube format larger than 128 MB. Expected: the Network tab shows a `/api/downloader/fetch?...` request (server route) and no `/vendor/yt-dlp-wasm` traffic; a job under the ceiling shows the opposite. (`app/downloads/page.tsx:315-320` labels the *inspected* source, not the running job, so read the Network tab.)

- [ ] **Step 6: Commit**

```bash
git add modules/downloader/transfer/transferManager.ts tests/client-engine-guard.test.ts
git commit -m "fix: route oversized client-engine downloads to the server"
```

---

### Task 4: Stop advertising pause for client-engine jobs

**Files:**
- Modify: `modules/downloader/transfer/transferManager.ts:85-92` (capabilities) and `:95-110` (`reconcileInterruptedJobs`)
- Modify: `tests/downloader-policies.test.ts` (inside the `derives accurate DownloadJobCapabilities` test)

**Interfaces:**
- Produces: unchanged signature; `canPause` is `false` when `job.engine === 'client'`.

- [ ] **Step 1: Write the failing test**

Append to the existing capabilities test in `tests/downloader-policies.test.ts`, after the `completed` assertion and before the closing `});`:

```ts
    // yt-dlp-wasm cannot abort: a client job keeps downloading after abort, so "pause"
    // would silently throw the bytes away. Cancel stays (it discards the result).
    expect(getDownloadJobCapabilities({ ...baseJob, engine: 'client' })).toMatchObject({
      canPause: false,
      canCancel: true,
    });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/downloader-policies.test.ts`
Expected: FAIL — `canPause` is `true`.

- [ ] **Step 3: Implement**

```ts
  return {
    // yt-dlp-wasm has no abort API, so pausing a client job only discards the finished buffer.
    canPause: isDownloading && job.engine !== 'client',
    canResume: (isPausedOrInterrupted || job.status === 'queued' || job.status === 'ready') && !isCompleted,
    canCancel: isDownloading || job.status === 'queued' || job.status === 'paused',
    canRetry: job.status === 'failed' || job.status === 'canceled',
    canExport: isCompleted && Boolean(job.opfsKey),
    canDeleteFile: Boolean(job.opfsKey) || isCompleted,
  };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test tests/downloader-policies.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Verify the UI follows**

On `/downloads`: a client job has no Pause button (`app/downloads/page.tsx:469` reads `caps.canPause`) and keeps Cancel; a server job keeps both.

- [ ] **Step 6: Say the truth on interrupted client jobs**

In `reconcileInterruptedJobs` (`transferManager.ts:95-110`), keep the same status but stop promising "continue" for a job that will restart:

```ts
        await db.downloadJobs.update(job.id, {
          status: 'paused',
          lastErrorCode: 'INTERRUPTED_BY_RELOAD',
          lastErrorMessage:
            job.engine === 'client'
              ? 'In-browser download stopped when the app closed. Resume restarts it.'
              : 'Transfer paused when app closed. Resume to continue.',
          updatedAt: now,
        });
```

- [ ] **Step 7: Commit**

```bash
git add modules/downloader/transfer/transferManager.ts tests/downloader-policies.test.ts
git commit -m "fix: hide pause for client-engine jobs that cannot be aborted"
```

---

### Task 5: Show the real in-browser engine state in Settings → Providers

**Files:**
- Modify: `modules/downloader/extractors/ytDlpClient.ts` (after `isClientEngineSupported`)
- Modify: `app/settings/providers/page.tsx` (state + the OPFS row area, `:158-217`)
- Modify: `lib/i18n.ts` (type `:285-299`, `en` `:602-618`, `vi` `:922-938`)

**Interfaces:**
- Produces: `type ClientEngineStatus = 'unsupported' | 'idle' | 'ready' | 'failed'` and `getClientEngineStatus()`. Callable in a browser only (it reads `Worker`/`WebAssembly`); starting no engine.

- [ ] **Step 1: Implement `getClientEngineStatus`**

```ts
export type ClientEngineStatus = 'unsupported' | 'idle' | 'ready' | 'failed';

/** Read-only view for Settings; calling it never starts the 43 MB engine download. */
export function getClientEngineStatus(): ClientEngineStatus {
  if (disabledAfterFailure) return 'failed';
  if (!isClientEngineSupported()) return 'unsupported';
  return handlePromise ? 'ready' : 'idle';
}
```

(`disabledAfterFailure` and `handlePromise` are module-level `let`s declared above; no reordering needed.)

- [ ] **Step 2: Add i18n keys to all three `providersRuntime` blocks**

```ts
    clientEngine: string;
    clientEngineUnsupported: string;
    clientEngineIdle: string;
    clientEngineReady: string;
    clientEngineFailed: string;
```

`en`: `"In-browser yt-dlp engine"`, `"Not supported"`, `"Not loaded yet"`, `"Loaded"`, `"Disabled after a failed load"`.
`vi`: `"yt-dlp chạy trong trình duyệt"`, `"Không hỗ trợ"`, `"Chưa tải"`, `"Đã tải"`, `"Đã tắt sau lỗi tải"`.

- [ ] **Step 3: Render the badge**

```tsx
const [engineStatus, setEngineStatus] = React.useState<ClientEngineStatus | null>(null);
// …inside the existing useEffect that sets runtimeCaps:
setEngineStatus(getClientEngineStatus());
```

Import `getClientEngineStatus, type ClientEngineStatus` from `@/modules/downloader/extractors/ytDlpClient`. Then inside the `runtimeCaps &&` grid:

```tsx
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t.providersRuntime.clientEngine}</span>
                <StatusBadge
                  label={
                    engineStatus === 'ready'
                      ? t.providersRuntime.clientEngineReady
                      : engineStatus === 'failed'
                        ? t.providersRuntime.clientEngineFailed
                        : engineStatus === 'idle'
                          ? t.providersRuntime.clientEngineIdle
                          : t.providersRuntime.clientEngineUnsupported
                  }
                  tone={engineStatus === 'ready' ? 'success' : engineStatus === 'failed' ? 'danger' : 'neutral'}
                />
              </div>
```

- [ ] **Step 4: Verify**

Run: `pnpm typecheck && pnpm lint`. `/settings/providers` reads "Not loaded yet" on Chrome, "Loaded" after a client download in the same tab, "Not supported" on a browser without JSPI.

- [ ] **Step 5: Commit**

```bash
git add modules/downloader/extractors/ytDlpClient.ts app/settings/providers/page.tsx lib/i18n.ts
git commit -m "feat: show in-browser yt-dlp engine status in provider settings"
```

---

### Task 6: Open a search result in YouTube Music

**Files:**
- Modify: `modules/youtube/utils/youtubeFormat.ts` (after `youtubeExternalUrl`)
- Modify: `components/shared/youtube/youtube-music-search.tsx:208` (after `<SaveAudioButton />`)
- Modify: `lib/i18n.ts` — retarget the **already present, unused** `openInMusic` string (`:455` EN, `:775` VI)

**Interfaces:**
- Produces: `youtubeMusicExternalUrl(videoId: string): string`. Reuses `t.youtube.openInMusic` (no new key).

- [ ] **Step 1: Add the helper**

```ts
export function youtubeMusicExternalUrl(videoId: string): string {
  return `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}
```

- [ ] **Step 2: Retarget the existing unused string**

EN `openInMusic: "Open in YouTube Music"`, VI `openInMusic: "Mở trong YouTube Music"`. (Grep confirms nothing renders it today.)

- [ ] **Step 3: Add the action**

After `<SaveAudioButton videoId={video.videoId} />`:

```tsx
              <Button size="icon-sm" variant="ghost" asChild>
                <a
                  href={youtubeMusicExternalUrl(video.videoId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t.youtube.openInMusic}
                  title={t.youtube.openInMusic}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
```

Add `ExternalLink` to the existing `lucide-react` import and `youtubeMusicExternalUrl` to the existing `@/modules/youtube/utils/youtubeFormat` import.

- [ ] **Step 4: Verify**

Run: `pnpm typecheck && pnpm lint`. `/music?tab=youtube` rows now have Watch / Save / YouTube Music; the last opens `music.youtube.com/watch?v=<same id>`.

- [ ] **Step 5: Commit**

```bash
git add modules/youtube/utils/youtubeFormat.ts components/shared/youtube/youtube-music-search.tsx lib/i18n.ts
git commit -m "feat: open a YouTube result in YouTube Music"
```

---

### Task 7: Deleting a download must not leave dangling playlist rows

**Files:**
- Modify: `modules/downloader/transfer/transferManager.ts` (`deleteDownloadFileAndRecord`)

**Interfaces:**
- Produces: unchanged `deleteDownloadFileAndRecord(jobId, deleteFileBytes = true)`; also drops `playlistItems` rows for the removed track.

- [ ] **Step 1: Implement**

Inside the `if (job?.opfsKey && deleteFileBytes)` branch, before `db.tracks.delete`:

```ts
    // A playlist row pointing at a deleted track renders as a silent gap in the playlist.
    await db.playlistItems.where('trackId').equals(`trk_${job.id}`).delete();
```

(`trackId` is indexed: `storage/db/mediaDb.ts:183`.)

- [ ] **Step 2: Verify manually**

Add a downloaded audio track to a playlist on `/music`, delete that download on `/downloads`, reopen the playlist: one fewer row, no broken entry. (No unit test: no fake IndexedDB in the repo.)

- [ ] **Step 3: Commit**

```bash
git add modules/downloader/transfer/transferManager.ts
git commit -m "fix: drop playlist rows when their downloaded track is deleted"
```

---

### Task 8: Record the YouTube audio-extraction trade-off

**Files:**
- Create: `docs/decisions/002-youtube-audio-extraction-tradeoff.md`
- Modify: `docs/TM-Youtube-Playback-WASM-Architecture-Review-v2.md` (§9 P0 policy section)

**Interfaces:**
- Produces: a written decision the next agent reads before "fixing" the policy.

- [ ] **Step 1: Write the ADR**

`# Architecture Decision Record 002: YouTube audio extraction stays enabled`

- **Context:** the app is a YouTube API Client (Data API search + IFrame player). Developer Policies forbid downloading or isolating YouTube audio, so `SaveAudioButton` plus the permissive YouTube entry in `policyRegistry` is a policy risk, not a bug.
- **Decision:** keep it (owner call, 2026-12-08). Personal-use tool, not a published YouTube integration.
- **Consequences:** `policyRegistry.ts` stays permissive and `tests/downloader-policies.test.ts:13-18` stays green; the official routes (IFrame player, **Open in YouTube Music**) remain the only recommended listening paths; if this ever ships as a YouTube API product, delete `SaveAudioButton`, re-block YouTube in the policy, and move listening to YouTube Music.
- Also record: extracted `googlevideo` URLs are never streamed directly (they expire within hours and are IP-bound) — OPFS-file playback only.

- [ ] **Step 2: Add the pointer in the review doc**

Under `### P0 — Policy/product boundary` (§9, line 314), append:
`**Resolved 2026-12-08:** kept as a personal-use feature; see \`docs/decisions/002-youtube-audio-extraction-tradeoff.md\`.`
Also point the §9 `P1 — Client memory/transfer` bullets at Tasks 3–4 (guardrail + pause) and this ADR (streaming URL rule) so the doc matches the code again.

- [ ] **Step 3: Commit**

```bash
git add docs/decisions/002-youtube-audio-extraction-tradeoff.md docs/TM-Youtube-Playback-WASM-Architecture-Review-v2.md
git commit -m "docs: record the YouTube audio-extraction trade-off"
```

---

## Final Verification

- [ ] `pnpm typecheck` — no errors
- [ ] `pnpm lint` — no errors
- [ ] `pnpm test` — all suites pass (44 today; expect +3 files / +6 tests)
- [ ] `pnpm run sync:ytdlp -- --strict` — exit 0
- [ ] Delete `public/vendor`, run the above — exit 1 with `missing:` lines; restore with `pnpm run sync:ytdlp`
- [ ] `curl /api/health` — `runtime.vendorRuntimeAvailable === true`
- [ ] Not verified here, must be reported as-is: real Android Chrome behavior, the first CI run on Node 26, Vercel/Cloudflare deploy on Node 26.
