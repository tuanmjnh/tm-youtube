// Copies the yt-dlp-wasm browser runtime into public/ so it is served as plain ES
// modules. Bundling it breaks the worker's dynamic `import()`, and a worker must be
// same-origin anyway. Run after `pnpm install`.
import fs from 'node:fs/promises';
import path from 'node:path';

const PKG = path.join('node_modules', '@project516', 'yt-dlp-wasm');
const OUT = path.join('public', 'vendor', 'yt-dlp-wasm');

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
  process.exit(0);
}

const { version } = JSON.parse(await fs.readFile(path.join(PKG, 'package.json'), 'utf8'));
console.log(`yt-dlp-wasm ${version} runtime copied to ${OUT}`);
