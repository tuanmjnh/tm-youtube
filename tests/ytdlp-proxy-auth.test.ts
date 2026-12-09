import { describe, expect, it } from 'vitest';
import { proxyRequestDenial } from '@/lib/ytdlpProxyAuth';
import { isServerExtractorSupported } from '@/modules/downloader/workers/vendorRuntime';

describe('proxyRequestDenial', () => {
  it('rejects a script that sends no browser metadata and no key', () => {
    const denial = proxyRequestDenial({ fetchSite: null, providedKey: null });
    expect(denial?.status).toBe(403);
  });

  it('rejects a cross-site fetch from another origin', () => {
    const denial = proxyRequestDenial({ fetchSite: 'cross-site', providedKey: null });
    expect(denial?.status).toBe(403);
  });

  it('allows the same-origin browser worker with no key configured', () => {
    expect(proxyRequestDenial({ fetchSite: 'same-origin', providedKey: null })).toBeNull();
  });

  it('requires a matching key once one is configured', () => {
    expect(
      proxyRequestDenial({ fetchSite: 'same-origin', providedKey: 'wrong', requiredKey: 'secret' })
        ?.status
    ).toBe(401);
    expect(
      proxyRequestDenial({ fetchSite: 'same-origin', providedKey: null, requiredKey: 'secret' })
        ?.status
    ).toBe(401);
    expect(
      proxyRequestDenial({ fetchSite: 'same-origin', providedKey: 'secret', requiredKey: 'secret' })
    ).toBeNull();
  });

  it('ignores an empty configured key instead of locking the route', () => {
    expect(proxyRequestDenial({ fetchSite: 'same-origin', providedKey: null, requiredKey: '' })).toBeNull();
  });
});

describe('isServerExtractorSupported', () => {
  it('rejects Node versions the yt-dlp-wasm server entry refuses to load', () => {
    expect(isServerExtractorSupported('20.11.0')).toBe(false);
    expect(isServerExtractorSupported('22.14.0')).toBe(false);
    expect(isServerExtractorSupported('24.23.0')).toBe(false);
  });

  it('accepts Node 25 and newer', () => {
    expect(isServerExtractorSupported('25.0.0')).toBe(true);
    expect(isServerExtractorSupported('26.1.2')).toBe(true);
  });

  it('treats an unparseable version as unsupported', () => {
    expect(isServerExtractorSupported('')).toBe(false);
  });
});
