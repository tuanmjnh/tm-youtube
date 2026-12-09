// Copies the yt-dlp-wasm browser runtime into public/ so it is served as plain ES
// modules. Bundling it breaks the worker's dynamic `import()`, and a worker must be
// same-origin anyway. Run after `pnpm install`.
import fs from 'node:fs/promises';
import path from 'node:path';

const PKG = path.join('node_modules', '@project516', 'yt-dlp-wasm');
const OUT = path.join('public', 'vendor', 'yt-dlp-wasm');
// CI passes --strict so a silently incomplete vendor tree fails the build instead of warning.
const strict = process.argv.includes('--strict');

// Keep src/ and dist/ siblings: worker.mjs resolves ../dist/wheel.json from itself.
async function copyDir(from, to, pattern) {
  await fs.mkdir(to, { recursive: true });
  for (const name of await fs.readdir(from)) {
    if (!pattern.test(name)) continue;
    await fs.copyFile(path.join(from, name), path.join(to, name));
  }
}

try {
  await copyDir(path.join(PKG, 'src'), path.join(OUT, 'src'), /\.(mjs|json)$/);
  await copyDir(path.join(PKG, 'dist'), path.join(OUT, 'dist'), /\.(json|whl)$/);
} catch (err) {
  // A missing package must not break `pnpm install`; downloads then use the server route.
  console.warn(`yt-dlp-wasm runtime not copied (${err.message})`);
  process.exit(strict ? 1 : 0);
}

const { version } = JSON.parse(await fs.readFile(path.join(PKG, 'package.json'), 'utf8'));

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

if (missing.length === 0) {
  console.log(`yt-dlp-wasm ${version} runtime copied to ${OUT} (runtime verified)`);
} else if (strict) {
  for (const rel of missing) console.error(`missing: ${rel}`);
  process.exit(1);
} else {
  console.warn(`yt-dlp-wasm ${version} runtime copied to ${OUT} (incomplete: ${missing.join(', ')})`);
}
