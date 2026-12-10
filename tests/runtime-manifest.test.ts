import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildRuntimeCacheNamespace,
  resolveEffectiveManifest,
  validateRuntimeManifest,
} from '@/modules/downloader/runtime/runtimeManifestSchema';

describe('WASM runtime manifest & self-host verification', () => {
  const manifestPath = path.join(
    process.cwd(),
    'public',
    'vendor',
    'yt-dlp-wasm',
    'runtime-manifest.json'
  );

  it('loads and validates the generated runtime-manifest.json with genuine SHA-256 digests on all self-hosted vendor files', () => {
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const manifest = validateRuntimeManifest(raw);

    expect(manifest.runtimeId).toBe('ytdlp-wasm');
    expect(manifest.assets.length).toBeGreaterThan(5);
    expect(manifest.cacheNamespace).toBe(
      buildRuntimeCacheNamespace(manifest.runtimeVersion, manifest.manifestVersion)
    );

    const selfHosted = manifest.assets.filter((a) => a.originType === 'self-hosted');
    const cdnCors = manifest.assets.filter((a) => a.originType === 'cdn-cors');

    expect(selfHosted.length).toBeGreaterThan(0);
    expect(cdnCors.length).toBeGreaterThan(0);

    for (const asset of selfHosted) {
      expect(asset.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(typeof asset.expectedBytes).toBe('number');
      const localPath = path.join(process.cwd(), 'public', asset.url.replace(/^\/+/, ''));
      const buf = fs.readFileSync(localPath);
      const actualSha = createHash('sha256').update(buf).digest('hex');
      expect(buf.byteLength).toBe(asset.expectedBytes);
      expect(actualSha).toBe(asset.sha256);
    }

    for (const asset of cdnCors) {
      expect(asset.corsRequired).toBe(true);
      // External CDN checksums must never be fabricated
      expect(asset.sha256).toBeUndefined();
    }

    const pyAsmMjs = cdnCors.find((a) => a.id === 'pyodide_asm_mjs');
    expect(pyAsmMjs?.url).toBe(
      `https://cdn.jsdelivr.net/pyodide/v${manifest.pyodideVersion}/full/pyodide.asm.mjs`
    );
    expect(manifest.assets.some((a) => a.url.endsWith('/pyodide.asm.js'))).toBe(false);
  });

  it('rejects duplicate asset ids or invalid digests', () => {
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const badDuplicate = {
      ...raw,
      assets: [raw.assets[0], raw.assets[0]],
    };
    expect(() => validateRuntimeManifest(badDuplicate)).toThrow(/Duplicate asset/i);

    const badHash = {
      ...raw,
      assets: [{ ...raw.assets[0], sha256: 'not-a-hash' }],
    };
    expect(() => validateRuntimeManifest(badHash)).toThrow(/Invalid sha256/i);
  });

  it('resolves NEXT_PUBLIC_YTDLP_* overrides cleanly onto the manifest', () => {
    const raw = validateRuntimeManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
    const overridden = resolveEffectiveManifest(raw, {
      pyodideIndexUrl: '/vendor/custom-pyodide/',
      ffmpegCoreUrl: 'https://assets.example.com/ffmpeg/',
      wheelUrl: 'https://assets.example.com/yt_dlp.whl',
    });

    const pyEntry = overridden.assets.find((a) => a.id === 'pyodide_entry');
    expect(pyEntry?.url).toBe('/vendor/custom-pyodide/pyodide.mjs');
    expect(pyEntry?.originType).toBe('self-hosted');
    expect(pyEntry?.corsRequired).toBe(false);

    const pyAsm = overridden.assets.find((a) => a.id === 'pyodide_asm_mjs');
    expect(pyAsm?.url).toBe('/vendor/custom-pyodide/pyodide.asm.mjs');

    const ffWasm = overridden.assets.find((a) => a.id === 'ffmpeg_core_wasm');
    expect(ffWasm?.url).toBe('https://assets.example.com/ffmpeg/ffmpeg-core.wasm');
    expect(ffWasm?.originType).toBe('custom-url');
    expect(ffWasm?.corsRequired).toBe(true);

    const whl = overridden.assets.find((a) => a.kind === 'wheel');
    expect(whl?.url).toBe('https://assets.example.com/yt_dlp.whl');
  });

  it('normalizes legacy pyodide_asm_js / pyodide.asm.js entries to pyodide_asm_mjs / pyodide.asm.mjs', () => {
    const raw = validateRuntimeManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
    const legacy = {
      ...raw,
      assets: raw.assets.map((asset) =>
        asset.id === 'pyodide_asm_mjs'
          ? {
              ...asset,
              id: 'pyodide_asm_js',
              url: `https://cdn.jsdelivr.net/pyodide/v${raw.pyodideVersion}/full/pyodide.asm.js`,
            }
          : asset
      ),
    };

    const normalized = resolveEffectiveManifest(legacy, {});
    const pyAsm = normalized.assets.find((a) => a.id === 'pyodide_asm_mjs');
    expect(pyAsm?.url).toBe(
      `https://cdn.jsdelivr.net/pyodide/v${raw.pyodideVersion}/full/pyodide.asm.mjs`
    );
    expect(normalized.assets.some((a) => a.url.endsWith('/pyodide.asm.js'))).toBe(false);
  });
});
