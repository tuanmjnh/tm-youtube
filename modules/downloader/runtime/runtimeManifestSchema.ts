export const RUNTIME_ID = 'ytdlp-wasm' as const;
export const RUNTIME_CACHE_PREFIX = 'tm-youtube-runtime-ytdlp-wasm-';

export type RuntimeAssetOriginType = 'self-hosted' | 'cdn-cors' | 'custom-url';
export type RuntimeAssetKind = 'script' | 'wasm' | 'data' | 'wheel' | 'json';

export interface RuntimeAssetSpec {
  id: string;
  url: string;
  kind: RuntimeAssetKind;
  originType: RuntimeAssetOriginType;
  required: boolean;
  corsRequired: boolean;
  expectedContentType?: string;
  expectedBytes?: number;
  sha256?: string;
  cacheable: boolean;
}

export interface RuntimeAssetManifest {
  manifestVersion: number;
  manifestRevision?: string;
  runtimeId: typeof RUNTIME_ID;
  runtimeVersion: string;
  pyodideVersion: string;
  ffmpegCoreVersion: string;
  cacheNamespace: string;
  estimatedTotalBytes: number;
  assets: RuntimeAssetSpec[];
}

export interface RuntimeEnvOverrides {
  pyodideIndexUrl?: string;
  ffmpegCoreUrl?: string;
  wheelUrl?: string;
}

export function buildRuntimeCacheNamespace(
  runtimeVersion: string,
  manifestVersion: number
): string {
  const safeVer = String(runtimeVersion || '0').replace(/[^a-zA-Z0-9._-]+/g, '-');
  return `${RUNTIME_CACHE_PREFIX}v${safeVer}-m${manifestVersion}`;
}

export function isValidAssetUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateRuntimeManifest(input: unknown): RuntimeAssetManifest {
  if (!input || typeof input !== 'object') {
    throw new Error('RUNTIME_MANIFEST_INVALID: Manifest must be a JSON object.');
  }
  const obj = input as Partial<RuntimeAssetManifest>;
  if (obj.runtimeId !== RUNTIME_ID) {
    throw new Error(`RUNTIME_MANIFEST_INVALID: Unexpected runtimeId "${String(obj.runtimeId)}".`);
  }
  if (typeof obj.manifestVersion !== 'number' || obj.manifestVersion < 1) {
    throw new Error('RUNTIME_MANIFEST_INVALID: manifestVersion must be a positive number.');
  }
  if (!obj.runtimeVersion || typeof obj.runtimeVersion !== 'string') {
    throw new Error('RUNTIME_MANIFEST_INVALID: runtimeVersion is required.');
  }
  if (!obj.pyodideVersion || !obj.ffmpegCoreVersion) {
    throw new Error('RUNTIME_MANIFEST_INVALID: pyodideVersion and ffmpegCoreVersion are required.');
  }
  if (typeof obj.cacheNamespace !== 'string' || !obj.cacheNamespace.startsWith(RUNTIME_CACHE_PREFIX)) {
    throw new Error('RUNTIME_MANIFEST_INVALID: cacheNamespace has an invalid prefix.');
  }
  if (!Array.isArray(obj.assets) || obj.assets.length === 0) {
    throw new Error('RUNTIME_MANIFEST_INVALID: Manifest must contain at least one asset.');
  }

  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();

  for (const item of obj.assets) {
    if (!item || typeof item !== 'object') {
      throw new Error('RUNTIME_MANIFEST_INVALID: Asset entry must be an object.');
    }
    if (!item.id || typeof item.id !== 'string') {
      throw new Error('RUNTIME_MANIFEST_INVALID: Every asset must have a valid id.');
    }
    if (seenIds.has(item.id)) {
      throw new Error(`RUNTIME_MANIFEST_INVALID: Duplicate asset id "${item.id}".`);
    }
    seenIds.add(item.id);

    if (!isValidAssetUrl(item.url)) {
      throw new Error(`RUNTIME_MANIFEST_INVALID: Invalid asset url "${String(item.url)}".`);
    }
    if (seenUrls.has(item.url)) {
      throw new Error(`RUNTIME_MANIFEST_INVALID: Duplicate asset url "${item.url}".`);
    }
    seenUrls.add(item.url);

    if (item.sha256 !== undefined && !/^[a-f0-9]{64}$/i.test(item.sha256)) {
      throw new Error(`RUNTIME_MANIFEST_INVALID: Invalid sha256 digest for "${item.id}".`);
    }
    if (
      item.expectedBytes !== undefined &&
      (typeof item.expectedBytes !== 'number' || item.expectedBytes < 0)
    ) {
      throw new Error(`RUNTIME_MANIFEST_INVALID: Invalid expectedBytes for "${item.id}".`);
    }
  }

  return obj as RuntimeAssetManifest;
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function classifyOverrideOrigin(url: string): RuntimeAssetOriginType {
  if (url.startsWith('/')) return 'self-hosted';
  if (typeof window !== 'undefined' && url.startsWith(window.location.origin)) {
    return 'self-hosted';
  }
  return 'custom-url';
}

export function resolveEffectiveManifest(
  manifest: RuntimeAssetManifest,
  overrides: RuntimeEnvOverrides = {
    pyodideIndexUrl: process.env.NEXT_PUBLIC_YTDLP_PYODIDE_URL,
    ffmpegCoreUrl: process.env.NEXT_PUBLIC_YTDLP_FFMPEG_CORE_URL,
    wheelUrl: process.env.NEXT_PUBLIC_YTDLP_WHEEL_URL,
  }
): RuntimeAssetManifest {
  const pyBase = overrides.pyodideIndexUrl ? stripTrailingSlash(overrides.pyodideIndexUrl.trim()) : null;
  const ffBase = overrides.ffmpegCoreUrl ? stripTrailingSlash(overrides.ffmpegCoreUrl.trim()) : null;
  const customWheel = overrides.wheelUrl?.trim() || null;

  const pyFileById: Record<string, string> = {
    pyodide_entry: 'pyodide.mjs',
    pyodide_asm_mjs: 'pyodide.asm.mjs',
    pyodide_asm_js: 'pyodide.asm.mjs',
    pyodide_asm_wasm: 'pyodide.asm.wasm',
    pyodide_lock: 'pyodide-lock.json',
    pyodide_stdlib: 'python_stdlib.zip',
  };

  const ffFileById: Record<string, string> = {
    ffmpeg_core_js: 'ffmpeg-core.js',
    ffmpeg_core_wasm: 'ffmpeg-core.wasm',
  };

  const resolvedAssets = manifest.assets.map((asset) => {
    const normalizedAsset: RuntimeAssetSpec =
      asset.id === 'pyodide_asm_js' || asset.url.endsWith('/pyodide.asm.js')
        ? {
            ...asset,
            id: 'pyodide_asm_mjs',
            url: asset.url.replace(/\/pyodide\.asm\.js$/, '/pyodide.asm.mjs'),
          }
        : asset;

    if (pyBase && normalizedAsset.id in pyFileById) {
      const nextUrl = `${pyBase}/${pyFileById[normalizedAsset.id]}`;
      const nextOrigin = classifyOverrideOrigin(nextUrl);
      return {
        ...normalizedAsset,
        url: nextUrl,
        originType: nextOrigin,
        corsRequired: nextOrigin !== 'self-hosted',
        sha256: undefined,
        expectedBytes: undefined,
      };
    }
    if (ffBase && normalizedAsset.id in ffFileById) {
      const nextUrl = `${ffBase}/${ffFileById[normalizedAsset.id]}`;
      const nextOrigin = classifyOverrideOrigin(nextUrl);
      return {
        ...normalizedAsset,
        url: nextUrl,
        originType: nextOrigin,
        corsRequired: nextOrigin !== 'self-hosted',
        sha256: undefined,
        expectedBytes: undefined,
      };
    }
    if (customWheel && normalizedAsset.kind === 'wheel') {
      const nextOrigin = classifyOverrideOrigin(customWheel);
      return {
        ...normalizedAsset,
        url: customWheel,
        originType: nextOrigin,
        corsRequired: nextOrigin !== 'self-hosted',
        sha256: undefined,
        expectedBytes: undefined,
      };
    }
    return normalizedAsset;
  });

  return validateRuntimeManifest({
    ...manifest,
    assets: resolvedAssets,
  });
}
