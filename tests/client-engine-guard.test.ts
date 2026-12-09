import { describe, expect, it } from 'vitest';
import { shouldRunClientTransfer } from '@/modules/downloader/transfer/transferManager';
import type { RuntimeCapabilities } from '@/modules/downloader/workers/extractorCapabilities';

const lowMemory: RuntimeCapabilities = {
  hasWebWorker: true,
  hasJspi: true,
  hasOpfs: true,
  hasSharedArrayBuffer: true,
  deviceMemoryGb: 4,
  recommendedMaxWasmSizeMb: 128,
  recommendedMaxConcurrentWorkers: 1,
  isLowMemoryDevice: true,
};

const desktop: RuntimeCapabilities = {
  ...lowMemory,
  deviceMemoryGb: 16,
  recommendedMaxWasmSizeMb: 512,
  isLowMemoryDevice: false,
};

const MB = 1024 * 1024;

describe('shouldRunClientTransfer', () => {
  it('blocks a 300 MB client download on a 4 GB phone', () => {
    const result = shouldRunClientTransfer({ totalBytes: 300 * MB }, lowMemory);
    expect(result.run).toBe(false);
    expect(result.maxAllowedMb).toBe(128);
    expect(result.reason).toContain('128');
  });

  it('allows the same file on a desktop ceiling', () => {
    expect(shouldRunClientTransfer({ totalBytes: 300 * MB }, desktop).run).toBe(true);
  });

  it('allows unknown-size sources; the extractor decides', () => {
    expect(shouldRunClientTransfer({}, lowMemory).run).toBe(true);
  });
});
