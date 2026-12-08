export interface RuntimeCapabilities {
  hasWebWorker: boolean;
  hasJspi: boolean;
  hasOpfs: boolean;
  hasSharedArrayBuffer: boolean;
  deviceMemoryGb: number | null;
  recommendedMaxWasmSizeMb: number;
  recommendedMaxConcurrentWorkers: number;
  isLowMemoryDevice: boolean;
}

export interface WasmAdapterComplianceEntry {
  id: 'yt-dlp-wasm' | 'ffmpeg-wasm';
  name: string;
  license: string;
  status: 'active' | 'lazy-worker-only';
  requiresJspi: boolean;
  notes: string;
}

export function detectRuntimeCapabilities(): RuntimeCapabilities {
  const hasWebWorker = typeof Worker !== 'undefined';
  const hasJspi =
    typeof WebAssembly !== 'undefined' && 'Suspending' in WebAssembly;
  const hasOpfs =
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage?.getDirectory === 'function';
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';

  const navWithMemory =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : undefined;
  const deviceMemoryGb =
    typeof navWithMemory?.deviceMemory === 'number' &&
    Number.isFinite(navWithMemory.deviceMemory)
      ? navWithMemory.deviceMemory
      : null;

  const isLowMemoryDevice = deviceMemoryGb !== null && deviceMemoryGb <= 4;
  const recommendedMaxWasmSizeMb = isLowMemoryDevice ? 128 : 512;

  return {
    hasWebWorker,
    hasJspi,
    hasOpfs,
    hasSharedArrayBuffer,
    deviceMemoryGb,
    recommendedMaxWasmSizeMb,
    recommendedMaxConcurrentWorkers: 1,
    isLowMemoryDevice,
  };
}

export function getLicenseComplianceMatrix(): WasmAdapterComplianceEntry[] {
  return [
    {
      id: 'yt-dlp-wasm',
      name: 'yt-dlp Extractor (browser Pyodide, server fallback)',
      license: 'AGPL-3.0-or-later / Unlicense (review required)',
      status: 'active',
      requiresJspi: true,
      notes:
        'Runs in a Dedicated Worker in this tab (Pyodide + ffmpeg.wasm) and writes the merged file straight into OPFS. Browsers without JSPI fall back to /api/downloader/inspect + /api/downloader/fetch.',
    },
    {
      id: 'ffmpeg-wasm',
      name: 'Optional Remux / Trim Worker (ffmpeg.wasm)',
      license: 'LGPL-2.1 (lazy worker bundle)',
      status: 'lazy-worker-only',
      requiresJspi: false,
      notes:
        'Prefers stream-copy (-c copy), runs max 1 worker at a time, and respects deviceMemory thresholds.',
    },
  ];
}

export interface TranscodeGuardrailResult {
  allowed: boolean;
  preferStreamCopy: boolean;
  maxAllowedMb: number;
  reason?: string;
}

export function evaluateTranscodeGuardrail(params: {
  sourceUrl?: string;
  estimatedBytes: number;
  capabilities: RuntimeCapabilities;
  overrideThresholdMb?: number;
}): TranscodeGuardrailResult {
  const maxAllowedMb =
    typeof params.overrideThresholdMb === 'number' && params.overrideThresholdMb > 0
      ? params.overrideThresholdMb
      : params.capabilities.recommendedMaxWasmSizeMb;

  const estimatedMb = params.estimatedBytes / (1024 * 1024);

  if (estimatedMb > maxAllowedMb) {
    return {
      allowed: false,
      preferStreamCopy: true,
      maxAllowedMb,
      reason: `Estimated file size (${estimatedMb.toFixed(1)} MB) exceeds safe mobile WASM guardrail (${maxAllowedMb} MB). Export directly from OPFS instead.`,
    };
  }

  return {
    allowed: true,
    preferStreamCopy: true,
    maxAllowedMb,
  };
}
