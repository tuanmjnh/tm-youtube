import {
  resolveEffectiveManifest,
  validateRuntimeManifest,
  type RuntimeAssetManifest,
  type RuntimeEnvOverrides,
} from './runtimeManifestSchema';

export const RUNTIME_MANIFEST_URL = '/vendor/yt-dlp-wasm/runtime-manifest.json';

export async function fetchRuntimeManifest(
  overrides?: RuntimeEnvOverrides,
  fetchImpl: typeof fetch = fetch
): Promise<RuntimeAssetManifest> {
  const res = await fetchImpl(RUNTIME_MANIFEST_URL, {
    cache: 'no-store',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error(`RUNTIME_MANIFEST_HTTP_${res.status}: Failed to load runtime manifest.`);
  }
  const raw = (await res.json()) as unknown;
  const validated = validateRuntimeManifest(raw);
  return resolveEffectiveManifest(validated, overrides);
}
