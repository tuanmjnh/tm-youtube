import fs from 'node:fs';
import path from 'node:path';

const REQUIRED = [
  'public/vendor/yt-dlp-wasm/src/browser.mjs',
  'public/vendor/yt-dlp-wasm/src/worker.mjs',
  'public/vendor/yt-dlp-wasm/dist/wheel.json',
];

/**
 * @project516/yt-dlp-wasm's Node entry declares engines.node >= 25. Below that the import
 * throws, which surfaces as an opaque TRANSFER_FAILED after a long wait.
 */
export function isServerExtractorSupported(version = process.versions.node): boolean {
  const major = Number(version.split('.')[0]);
  return Number.isFinite(major) && major >= 25;
}

/** Presence check only: test-running the worker means downloading ~43 MB of Pyodide. */
export function checkVendorRuntime(rootDir = process.cwd()): { available: boolean; missing: string[] } {
  try {
    const missing = REQUIRED.filter((rel) => !fs.existsSync(path.join(rootDir, ...rel.split('/'))));
    return { available: missing.length === 0, missing };
  } catch {
    // shortcut: on a runtime without node:fs this reads false even when public/vendor is served — acceptable while Vercel/Node is the deploy target; revisit if Cloudflare becomes primary.
    return { available: false, missing: REQUIRED };
  }
}
