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
