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
