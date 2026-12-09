import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Service Worker cache prefix allowlist', () => {
  const swSource = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');

  it('uses explicit cache prefixes so activate cleanup never deletes runtime caches', () => {
    expect(swSource).toContain("const RUNTIME_CACHE_PREFIX = 'tm-youtube-runtime-ytdlp-wasm-';");
    expect(swSource).toContain('!isAppRuntimeCacheKey(k)');
    expect(swSource).not.toMatch(/keys\.filter\(\(k\)\s*=>\s*k\s*!==\s*CACHE_NAME\)\.map/);
  });

  it('never caches API endpoints or Range media requests', () => {
    expect(swSource).toContain("if (req.headers.has('range')) return;");
    expect(swSource).toContain("url.pathname.startsWith('/api/')");
    expect(swSource).toContain("match.type !== 'opaque'");
  });
});
