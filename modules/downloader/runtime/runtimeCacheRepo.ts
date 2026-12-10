import {
  RUNTIME_CACHE_PREFIX,
  type RuntimeAssetManifest,
  type RuntimeAssetSpec,
} from './runtimeManifestSchema';

export interface VerifiedAssetPayload {
  responseToCache: Response;
  bytes: number;
  sha256?: string;
  contentType: string;
  etag?: string;
}

export interface AssetReconciliationEntry {
  assetId: string;
  url: string;
  required: boolean;
  originType: RuntimeAssetSpec['originType'];
  status: 'verified' | 'missing' | 'invalid';
  bytes: number;
  contentType?: string;
  error?: string;
}

export interface CacheReconciliationResult {
  namespace: string;
  totalRequiredCount: number;
  validRequiredCount: number;
  totalCachedBytes: number;
  missingRequiredIds: string[];
  invalidIds: string[];
  perAsset: AssetReconciliationEntry[];
}

export function isCacheStorageSupported(): boolean {
  return typeof caches !== 'undefined';
}

export function stagingNamespaceFor(targetNamespace: string): string {
  return `${targetNamespace}-staging`;
}

export function listAppRuntimeCaches(keys: string[]): string[] {
  return keys.filter((key) => key.startsWith(RUNTIME_CACHE_PREFIX));
}

export async function sha256HexFromBuffer(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WEB_CRYPTO_UNAVAILABLE: SHA-256 verification requires SubtleCrypto.');
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function isAcceptableContentType(
  spec: RuntimeAssetSpec,
  rawContentType: string | null
): boolean {
  const ct = (rawContentType ?? '').toLowerCase();
  // HTML error pages (e.g. SPA fallback or 404/502 gateway page) must always fail verification.
  if (ct.includes('text/html')) return false;
  if (!spec.expectedContentType || !ct) return true;
  if (ct.includes('application/octet-stream')) return true;
  switch (spec.expectedContentType) {
    case 'javascript':
      return ct.includes('javascript') || ct.includes('ecmascript');
    case 'wasm':
      return ct.includes('wasm') || ct.includes('application/octet-stream');
    case 'json':
      return ct.includes('json');
    case 'zip':
      // jsDelivr's Pyodide bucket serves python_stdlib.zip with content-type application/wasm
      return ct.includes('zip') || ct.includes('octet-stream') || ct.includes('wasm');
    default:
      return ct.includes(spec.expectedContentType.toLowerCase());
  }
}

export async function preflightStorageQuota(requiredBytes: number): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== 'function'
  ) {
    return;
  }
  try {
    const { quota, usage } = await navigator.storage.estimate();
    if (typeof quota === 'number' && typeof usage === 'number' && quota > 0) {
      const available = Math.max(0, quota - usage);
      // Require 10% headroom above the manifest size to avoid mid-staging eviction.
      const neededWithHeadroom = Math.round(requiredBytes * 1.1);
      if (available < neededWithHeadroom) {
        throw new Error(
          `INSUFFICIENT_STORAGE_QUOTA: Available browser quota (${Math.round(available / (1024 * 1024))} MB) is below the required ~${Math.round(neededWithHeadroom / (1024 * 1024))} MB.`
        );
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('INSUFFICIENT_STORAGE_QUOTA')) {
      throw err;
    }
  }
}

async function readResponseBufferWithProgress(
  response: Response,
  onChunk?: (chunkBytes: number) => void
): Promise<ArrayBuffer> {
  if (!response.body || !onChunk) {
    const buf = await response.arrayBuffer();
    onChunk?.(buf.byteLength);
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      total += value.byteLength;
      onChunk(value.byteLength);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

export async function verifyAndBufferResponse(
  spec: RuntimeAssetSpec,
  response: Response,
  onChunk?: (chunkBytes: number) => void
): Promise<VerifiedAssetPayload> {
  if (response.type === 'opaque') {
    throw new Error(`OPAQUE_CORS_RESPONSE: "${spec.id}" returned an opaque non-CORS response.`);
  }
  if (!response.ok) {
    throw new Error(`HTTP_${response.status}: Failed verifying asset "${spec.id}".`);
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (!isAcceptableContentType(spec, contentType)) {
    throw new Error(
      `INVALID_CONTENT_TYPE: Asset "${spec.id}" returned unexpected content-type "${contentType}".`
    );
  }

  const buffer = await readResponseBufferWithProgress(response, onChunk);
  if (buffer.byteLength <= 0) {
    throw new Error(`EMPTY_ASSET: Asset "${spec.id}" is empty (0 bytes).`);
  }
  if (typeof spec.expectedBytes === 'number' && buffer.byteLength !== spec.expectedBytes) {
    throw new Error(
      `BYTE_SIZE_MISMATCH: Asset "${spec.id}" expected ${spec.expectedBytes} bytes, got ${buffer.byteLength}.`
    );
  }

  let computedSha: string | undefined;
  if (spec.sha256) {
    computedSha = await sha256HexFromBuffer(buffer);
    if (computedSha.toLowerCase() !== spec.sha256.toLowerCase()) {
      throw new Error(`CHECKSUM_MISMATCH: SHA-256 verification failed for "${spec.id}".`);
    }
  }

  const normalizedHeaders = new Headers();
  if (contentType) normalizedHeaders.set('content-type', contentType);
  const etag = response.headers.get('etag') ?? undefined;
  if (etag) normalizedHeaders.set('etag', etag);
  normalizedHeaders.set('content-length', String(buffer.byteLength));
  normalizedHeaders.set('x-tm-runtime-verified', '1');

  const responseToCache = new Response(buffer, {
    status: 200,
    statusText: 'OK',
    headers: normalizedHeaders,
  });

  return {
    responseToCache,
    bytes: buffer.byteLength,
    sha256: computedSha,
    contentType,
    etag,
  };
}

export async function fetchAndVerifyAsset(
  spec: RuntimeAssetSpec,
  signal: AbortSignal,
  onChunk?: (chunkBytes: number) => void,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedAssetPayload> {
  const response = await fetchImpl(spec.url, {
    method: 'GET',
    mode: spec.corsRequired ? 'cors' : 'same-origin',
    credentials: spec.corsRequired ? 'omit' : 'same-origin',
    cache: 'no-cache',
    signal,
  });
  return verifyAndBufferResponse(spec, response, onChunk);
}

export async function reconcileCacheNamespace(
  manifest: RuntimeAssetManifest,
  namespace: string,
  deepVerify = true
): Promise<CacheReconciliationResult> {
  if (!isCacheStorageSupported()) {
    return {
      namespace,
      totalRequiredCount: manifest.assets.filter((a) => a.required).length,
      validRequiredCount: 0,
      totalCachedBytes: 0,
      missingRequiredIds: manifest.assets.filter((a) => a.required).map((a) => a.id),
      invalidIds: [],
      perAsset: manifest.assets.map((a) => ({
        assetId: a.id,
        url: a.url,
        required: a.required,
        originType: a.originType,
        status: 'missing',
        bytes: 0,
      })),
    };
  }

  const allKeys = await caches.keys();
  if (!allKeys.includes(namespace)) {
    return {
      namespace,
      totalRequiredCount: manifest.assets.filter((a) => a.required).length,
      validRequiredCount: 0,
      totalCachedBytes: 0,
      missingRequiredIds: manifest.assets.filter((a) => a.required).map((a) => a.id),
      invalidIds: [],
      perAsset: manifest.assets.map((a) => ({
        assetId: a.id,
        url: a.url,
        required: a.required,
        originType: a.originType,
        status: 'missing',
        bytes: 0,
      })),
    };
  }

  const cache = await caches.open(namespace);
  const missingRequiredIds: string[] = [];
  const invalidIds: string[] = [];
  const perAsset: AssetReconciliationEntry[] = [];
  let validRequiredCount = 0;
  let totalCachedBytes = 0;

  for (const spec of manifest.assets) {
    const cached = await cache.match(spec.url);
    if (!cached) {
      if (spec.required) missingRequiredIds.push(spec.id);
      perAsset.push({
        assetId: spec.id,
        url: spec.url,
        required: spec.required,
        originType: spec.originType,
        status: 'missing',
        bytes: 0,
      });
      continue;
    }

    if (cached.type === 'opaque' || !cached.ok || !isAcceptableContentType(spec, cached.headers.get('content-type'))) {
      if (spec.required) invalidIds.push(spec.id);
      perAsset.push({
        assetId: spec.id,
        url: spec.url,
        required: spec.required,
        originType: spec.originType,
        status: 'invalid',
        bytes: 0,
        error: 'Cached entry failed header or CORS validation.',
      });
      continue;
    }

    if (deepVerify) {
      try {
        const verified = await verifyAndBufferResponse(spec, cached.clone());
        totalCachedBytes += verified.bytes;
        if (spec.required) validRequiredCount += 1;
        perAsset.push({
          assetId: spec.id,
          url: spec.url,
          required: spec.required,
          originType: spec.originType,
          status: 'verified',
          bytes: verified.bytes,
          contentType: verified.contentType,
        });
      } catch (err) {
        if (spec.required) invalidIds.push(spec.id);
        perAsset.push({
          assetId: spec.id,
          url: spec.url,
          required: spec.required,
          originType: spec.originType,
          status: 'invalid',
          bytes: 0,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      const headerLen = Number(cached.headers.get('content-length') || '0');
      const approxBytes = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : spec.expectedBytes ?? 0;
      if (approxBytes <= 0) {
        if (spec.required) invalidIds.push(spec.id);
        perAsset.push({
          assetId: spec.id,
          url: spec.url,
          required: spec.required,
          originType: spec.originType,
          status: 'invalid',
          bytes: 0,
          error: 'Cached asset missing byte length metadata.',
        });
        continue;
      }
      totalCachedBytes += approxBytes;
      if (spec.required) validRequiredCount += 1;
      perAsset.push({
        assetId: spec.id,
        url: spec.url,
        required: spec.required,
        originType: spec.originType,
        status: 'verified',
        bytes: approxBytes,
        contentType: cached.headers.get('content-type') ?? undefined,
      });
    }
  }

  return {
    namespace,
    totalRequiredCount: manifest.assets.filter((a) => a.required).length,
    validRequiredCount,
    totalCachedBytes,
    missingRequiredIds,
    invalidIds,
    perAsset,
  };
}

/**
 * Promotes verified entries from a staging namespace into targetNamespace and removes
 * superseded runtime caches afterward (preserving non-runtime caches such as app shell).
 */
export async function promoteStagingCache(
  stagingNamespace: string,
  targetNamespace: string
): Promise<void> {
  if (!isCacheStorageSupported()) return;
  const staging = await caches.open(stagingNamespace);
  const requests = await staging.keys();
  const target = await caches.open(targetNamespace);

  for (const req of requests) {
    const res = await staging.match(req);
    if (res) {
      await target.put(req, res.clone());
    }
  }

  await caches.delete(stagingNamespace);

  const existing = listAppRuntimeCaches(await caches.keys());
  for (const key of existing) {
    if (key !== targetNamespace) {
      await caches.delete(key);
    }
  }
}

export async function clearAllRuntimeCaches(): Promise<string[]> {
  if (!isCacheStorageSupported()) return [];
  const runtimeKeys = listAppRuntimeCaches(await caches.keys());
  await Promise.all(runtimeKeys.map((key) => caches.delete(key)));
  return runtimeKeys;
}
