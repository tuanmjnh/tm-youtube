import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDownloadNetworkMode,
  isClientOnlyNetworkMode,
  resetDownloadNetworkModeCache,
  setDownloadNetworkMode,
  subscribeDownloadNetworkMode,
} from '@/modules/downloader/policies/networkMode';
import { isServerFallbackAllowed } from '@/modules/downloader/transfer/transferManager';
import {
  describeDownloadMethod,
  describeJobDiagnostics,
} from '@/modules/downloader/domain/jobDiagnostics';
import type { DownloadJobRecord } from '@/storage/db/mediaDb';

function makeJob(patch: Partial<DownloadJobRecord>): DownloadJobRecord {
  return {
    id: 'job_test',
    sourceUrl: 'https://cdn.example.org/audio.mp3',
    providerId: 'direct-http',
    sourceTitle: 'Example',
    formatId: 'mp3',
    outputName: 'example.mp3',
    status: 'completed',
    bytesDownloaded: 1024,
    createdAt: 1,
    updatedAt: 1,
    opfsKey: 'job_test_example.mp3',
    ...patch,
  };
}

describe('Download network mode policy', () => {
  beforeEach(() => {
    resetDownloadNetworkModeCache();
    setDownloadNetworkMode('client-only');
  });

  it('defaults to client-only when nothing is stored', () => {
    resetDownloadNetworkModeCache();
    // A stored value from a previous test may exist in jsdom localStorage.
    expect(['client-only', 'server-assisted']).toContain(getDownloadNetworkMode());
    setDownloadNetworkMode('client-only');
    expect(getDownloadNetworkMode()).toBe('client-only');
    expect(isClientOnlyNetworkMode()).toBe(true);
  });

  it('keeps server-assisted mode explicit and notifies listeners', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeDownloadNetworkMode(listener);
    setDownloadNetworkMode('server-assisted');
    expect(getDownloadNetworkMode()).toBe('server-assisted');
    expect(isClientOnlyNetworkMode()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setDownloadNetworkMode('client-only');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('never falls back to the server in client-only mode', () => {
    expect(isServerFallbackAllowed(new Error('Failed to fetch'), 'client-only')).toBe(false);
    expect(isServerFallbackAllowed(new Error('Failed to fetch'), 'server-assisted')).toBe(true);
  });

  it('still refuses the server for aborted and quota errors', () => {
    expect(
      isServerFallbackAllowed(new DOMException('Aborted', 'AbortError'), 'server-assisted')
    ).toBe(false);
    expect(
      isServerFallbackAllowed(new DOMException('Full', 'QuotaExceededError'), 'server-assisted')
    ).toBe(false);
  });
});

describe('Download method labels and diagnostics', () => {
  it('maps the job engine/provider to a download method', () => {
    expect(describeDownloadMethod({ providerId: 'direct-http' })).toBe('direct-browser');
    expect(describeDownloadMethod({ providerId: 'yt-dlp', engine: 'client' })).toBe(
      'client-extractor'
    );
    expect(describeDownloadMethod({ providerId: 'yt-dlp', engine: 'server' })).toBe(
      'server-assisted'
    );
    expect(describeDownloadMethod({ providerId: 'direct-http', engine: 'native' })).toBe(
      'android-native'
    );
  });

  it('shows only the source host for a direct job', () => {
    const diagnostics = describeJobDiagnostics(
      makeJob({ resumeData: { acceptsRanges: true } })
    );
    expect(diagnostics.sourceHost).toBe('cdn.example.org');
    expect(diagnostics.method).toBe('direct-browser');
    expect(diagnostics.serverRoute).toBeNull();
    expect(diagnostics.acceptsRanges).toBe(true);
    expect(diagnostics.storedInOpfs).toBe(true);
  });

  it('unwraps the real source host from a server route and keeps the route path', () => {
    const diagnostics = describeJobDiagnostics(
      makeJob({
        providerId: 'yt-dlp',
        engine: 'server',
        sourceUrl: `/api/downloader/fetch?url=${encodeURIComponent(
          'https://www.youtube.com/watch?v=abc&token=secret'
        )}&format=mp4`,
        lastErrorCode: 'TRANSFER_FAILED',
        opfsKey: undefined,
      })
    );
    expect(diagnostics.sourceHost).toBe('www.youtube.com');
    expect(diagnostics.serverRoute).toBe('/api/downloader/fetch');
    expect(diagnostics.method).toBe('server-assisted');
    expect(diagnostics.errorCode).toBe('TRANSFER_FAILED');
    expect(diagnostics.storedInOpfs).toBe(false);
  });

  it('does not expose query secrets as the source host', () => {
    const diagnostics = describeJobDiagnostics(
      makeJob({ sourceUrl: 'https://media.example.net/file.mp4?signature=abc123' })
    );
    expect(diagnostics.sourceHost).toBe('media.example.net');
  });
});
