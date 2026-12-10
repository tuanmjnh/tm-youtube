// Copies the yt-dlp-wasm browser runtime into public/ so it is served as plain ES
// modules and generates public/vendor/yt-dlp-wasm/runtime-manifest.json with real
// byte sizes and SHA-256 digests for runtime verification. Run after `pnpm install`.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const PKG = path.join('node_modules', '@project516', 'yt-dlp-wasm');
const OUT = path.join('public', 'vendor', 'yt-dlp-wasm');
const MANIFEST_PATH = path.join(OUT, 'runtime-manifest.json');
const MANIFEST_SCHEMA_VERSION = 1;
// CI passes --strict so a silently incomplete vendor tree fails the build instead of warning.
const strict = process.argv.includes('--strict');

const NODE_ONLY_FILES = new Set(['node.mjs', 'host-node.mjs']);

async function copyDir(from, to, pattern) {
  await fs.mkdir(to, { recursive: true });
  for (const name of await fs.readdir(from)) {
    if (!pattern.test(name)) continue;
    await fs.copyFile(path.join(from, name), path.join(to, name));
  }
}

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function assetKindForPath(rel) {
  if (rel.endsWith('.whl')) return 'wheel';
  if (rel.endsWith('.json')) return 'json';
  if (rel.endsWith('.wasm')) return 'wasm';
  if (rel.endsWith('.mjs') || rel.endsWith('.js')) return 'script';
  return 'data';
}

function contentTypeForPath(rel) {
  if (rel.endsWith('.mjs') || rel.endsWith('.js')) return 'javascript';
  if (rel.endsWith('.json')) return 'json';
  if (rel.endsWith('.wasm')) return 'wasm';
  return 'octet-stream';
}

function parseVersionsMjs(source) {
  const pyMatch = source.match(/PYODIDE_VERSION\s*=\s*['"]([^'"]+)['"]/);
  const ffMatch = source.match(/FFMPEG_CORE_VERSION\s*=\s*['"]([^'"]+)['"]/);
  return {
    pyodideVersion: pyMatch?.[1] ?? '314.0.8',
    ffmpegCoreVersion: ffMatch?.[1] ?? '0.19.0',
  };
}

try {
  await copyDir(path.join(PKG, 'src'), path.join(OUT, 'src'), /\.(mjs|json)$/);
  await copyDir(path.join(PKG, 'dist'), path.join(OUT, 'dist'), /\.(json|whl)$/);
} catch (err) {
  console.warn(`yt-dlp-wasm runtime not copied (${err.message})`);
  process.exit(strict ? 1 : 0);
}

const { version } = JSON.parse(await fs.readFile(path.join(PKG, 'package.json'), 'utf8'));
const versionsSource = await fs.readFile(path.join(OUT, 'src', 'versions.mjs'), 'utf8');
const { pyodideVersion, ffmpegCoreVersion } = parseVersionsMjs(versionsSource);

const missing = [];
let wheel = null;
try {
  wheel = JSON.parse(await fs.readFile(path.join(OUT, 'dist', 'wheel.json'), 'utf8')).wheel;
} catch {
  // reported below
}
for (const rel of ['src/browser.mjs', 'src/worker.mjs', 'dist/wheel.json', ...(wheel ? [`dist/${wheel}`] : [])]) {
  await fs.access(path.join(OUT, ...rel.split('/'))).catch(() => missing.push(rel));
}

if (missing.length > 0) {
  if (strict) {
    for (const rel of missing) console.error(`missing: ${rel}`);
    process.exit(1);
  }
  console.warn(`yt-dlp-wasm ${version} runtime copied to ${OUT} (incomplete: ${missing.join(', ')})`);
}

const browserSrcFiles = (await fs.readdir(path.join(OUT, 'src')))
  .filter((name) => /\.(mjs|json)$/.test(name) && !NODE_ONLY_FILES.has(name))
  .sort();

const distFiles = (await fs.readdir(path.join(OUT, 'dist')))
  .filter((name) => /\.(json|whl)$/.test(name))
  .sort();

const localRelPaths = [
  ...browserSrcFiles.map((f) => `src/${f}`),
  ...distFiles.map((f) => `dist/${f}`),
];

const assets = [];
for (const rel of localRelPaths) {
  const fullPath = path.join(OUT, ...rel.split('/'));
  const buf = await fs.readFile(fullPath);
  const id = `vendor_${rel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
  assets.push({
    id,
    url: `/vendor/yt-dlp-wasm/${rel}`,
    kind: assetKindForPath(rel),
    originType: 'self-hosted',
    required: true,
    corsRequired: false,
    expectedContentType: contentTypeForPath(rel),
    expectedBytes: buf.byteLength,
    sha256: sha256Hex(buf),
    cacheable: true,
  });
}

const pyodideBase = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full`;
const ffmpegBase = `https://cdn.jsdelivr.net/npm/@project516/ffmpeg-wasm-core-jspi@${ffmpegCoreVersion}/dist/esm`;

// External CDN assets use strict CORS verification + content-type checks (checksums are not fabricated).
assets.push(
  {
    id: 'pyodide_entry',
    url: `${pyodideBase}/pyodide.mjs`,
    kind: 'script',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'javascript',
    cacheable: true,
  },
  {
    id: 'pyodide_asm_mjs',
    url: `${pyodideBase}/pyodide.asm.mjs`,
    kind: 'script',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'javascript',
    cacheable: true,
  },
  {
    id: 'pyodide_asm_wasm',
    url: `${pyodideBase}/pyodide.asm.wasm`,
    kind: 'wasm',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'wasm',
    cacheable: true,
  },
  {
    id: 'pyodide_lock',
    url: `${pyodideBase}/pyodide-lock.json`,
    kind: 'json',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'json',
    cacheable: true,
  },
  {
    id: 'pyodide_stdlib',
    url: `${pyodideBase}/python_stdlib.zip`,
    kind: 'data',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'zip',
    cacheable: true,
  },
  {
    id: 'ffmpeg_core_js',
    url: `${ffmpegBase}/ffmpeg-core.js`,
    kind: 'script',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'javascript',
    cacheable: true,
  },
  {
    id: 'ffmpeg_core_wasm',
    url: `${ffmpegBase}/ffmpeg-core.wasm`,
    kind: 'wasm',
    originType: 'cdn-cors',
    required: true,
    corsRequired: true,
    expectedContentType: 'wasm',
    cacheable: true,
  }
);

const localBytes = assets.reduce((sum, item) => sum + (item.expectedBytes ?? 0), 0);
// Conservative estimate covering self-hosted + Pyodide core + FFmpeg core (~43 MB).
const ESTIMATED_CDN_BYTES = 43 * 1024 * 1024;
const manifestDigest = sha256Hex(
  Buffer.from(
    JSON.stringify({
      version,
      pyodideVersion,
      ffmpegCoreVersion,
      local: assets.filter((a) => a.sha256).map((a) => [a.id, a.sha256, a.expectedBytes]),
    })
  )
).slice(0, 12);

const safeVer = String(version).replace(/[^a-zA-Z0-9._-]+/g, '-');
const manifest = {
  manifestVersion: MANIFEST_SCHEMA_VERSION,
  manifestRevision: manifestDigest,
  runtimeId: 'ytdlp-wasm',
  runtimeVersion: version,
  pyodideVersion,
  ffmpegCoreVersion,
  cacheNamespace: `tm-youtube-runtime-ytdlp-wasm-v${safeVer}-m${MANIFEST_SCHEMA_VERSION}`,
  estimatedTotalBytes: localBytes + ESTIMATED_CDN_BYTES,
  assets,
};

await fs.writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

if (missing.length === 0) {
  console.log(
    `yt-dlp-wasm ${version} runtime copied to ${OUT} (${assets.length} manifest assets, runtime verified)`
  );
}
