import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __setEngineFactoryForTest,
  classifyInitError,
  extractMediaInBrowser,
  getBrowserSupportInfo,
  getClientEngineError,
  getClientEngineErrorCode,
  getClientEngineStatus,
  getExtractionProxyHost,
  getLastExtractorErrorCode,
  getLastExtractorOutcome,
  getYtDlpRuntimeDiagnostics,
  hasJspiSupport,
  initializeClientEngine,
  isClientEngineSupported,
  resetClientEngine,
  type EngineOptions,
} from '@/modules/downloader/extractors/ytDlpClient';
import { YtDlpProvider } from '@/modules/downloader/providers/ytDlpProvider';
import {
  getDownloadNetworkMode,
  resetDownloadNetworkModeCache,
  setDownloadNetworkMode,
} from '@/modules/downloader/policies/networkMode';

const CONTENT_URL = 'https://vimeo.com/123456789';

function enableJspi() {
  Object.defineProperty(WebAssembly, 'Suspending', {
    configurable: true,
    value: function Suspending() {},
  });
  Object.defineProperty(WebAssembly, 'promising', {
    configurable: true,
    value: function promising() {},
  });
}

function disableJspi() {
  Object.defineProperty(WebAssembly, 'Suspending', { configurable: true, value: undefined });
  Object.defineProperty(WebAssembly, 'promising', { configurable: true, value: undefined });
}

function makeHandle() {
  return {
    extractInfo: vi.fn(async () => ({
      title: 'Sample Video',
      formats: [
        {
          format_id: 'mp4-720',
          ext: 'mp4',
          acodec: 'mp4a.40.2',
          vcodec: 'avc1.64001f',
          url: 'https://cdn.example.org/sample.mp4',
        },
      ],
    })),
    download: vi.fn(async () => []),
    close: vi.fn(async () => undefined),
  };
}

describe('yt-dlp JSPI detection decoupled from engine initialization', () => {
  beforeEach(async () => {
    vi.unstubAllEnvs();
    resetDownloadNetworkModeCache();
    setDownloadNetworkMode('client-only');
    __setEngineFactoryForTest(null);
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('location', { href: 'https://app.test/' });
    enableJspi();
    await resetClientEngine();
  });

  afterEach(async () => {
    __setEngineFactoryForTest(null);
    await resetClientEngine().catch(() => undefined);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    disableJspi();
  });

  it('reports unsupported when WebAssembly.Suspending is missing', () => {
    Object.defineProperty(WebAssembly, 'Suspending', { configurable: true, value: undefined });
    const info = getBrowserSupportInfo();
    expect(info.suspending).toBe(false);
    expect(info.promising).toBe(true);
    expect(info.jspiSupported).toBe(false);
    expect(hasJspiSupport()).toBe(false);
    expect(isClientEngineSupported()).toBe(false);
    expect(getClientEngineStatus()).toBe('unsupported');
  });

  it('reports unsupported when WebAssembly.promising is missing', () => {
    Object.defineProperty(WebAssembly, 'promising', { configurable: true, value: undefined });
    const info = getBrowserSupportInfo();
    expect(info.suspending).toBe(true);
    expect(info.promising).toBe(false);
    expect(info.jspiSupported).toBe(false);
    expect(hasJspiSupport()).toBe(false);
    expect(isClientEngineSupported()).toBe(false);
    expect(getClientEngineStatus()).toBe('unsupported');
  });

  it('keeps isClientEngineSupported() === true when engine initialization fails', async () => {
    __setEngineFactoryForTest(async () => {
      throw new Error('Failed to load pyodide.asm.wasm from CDN');
    });

    const initResult = await initializeClientEngine();
    expect(initResult.status).toBe('failed');
    expect(initResult.errorCode).toBe('PYODIDE_INITIALIZATION_FAILED');
    // Critical regression guard: init failure MUST NEVER report JSPI unsupported!
    expect(hasJspiSupport()).toBe(true);
    expect(isClientEngineSupported()).toBe(true);
    expect(getClientEngineStatus()).toBe('failed');
    expect(getClientEngineErrorCode()).toBe('PYODIDE_INITIALIZATION_FAILED');
  });

  it('supports idle -> loading -> ready lifecycle and clean reset/retry', async () => {
    expect(getClientEngineStatus()).toBe('idle');

    let resolveInit: (h: ReturnType<typeof makeHandle>) => void = () => undefined;
    const factory = vi.fn(
      () =>
        new Promise<ReturnType<typeof makeHandle>>((resolve) => {
          resolveInit = resolve;
        })
    );
    __setEngineFactoryForTest(factory);

    const pending = initializeClientEngine();
    expect(getClientEngineStatus()).toBe('loading');
    await vi.waitFor(() => expect(factory).toHaveBeenCalledTimes(1));
    resolveInit(makeHandle());
    const result = await pending;
    expect(result.status).toBe('ready');
    expect(getClientEngineStatus()).toBe('ready');

    await resetClientEngine();
    expect(getClientEngineStatus()).toBe('idle');
    expect(getClientEngineErrorCode()).toBeNull();
    expect(getClientEngineError()).toBeNull();
  });
});

describe('yt-dlp engine initialization error classification & optional proxy', () => {
  beforeEach(async () => {
    vi.unstubAllEnvs();
    resetDownloadNetworkModeCache();
    setDownloadNetworkMode('client-only');
    __setEngineFactoryForTest(null);
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('location', { href: 'https://app.test/' });
    enableJspi();
    await resetClientEngine();
  });

  afterEach(async () => {
    __setEngineFactoryForTest(null);
    await resetClientEngine().catch(() => undefined);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    disableJspi();
  });

  it('classifies worker, wasm, pyodide, ffmpeg, asset, and proxy init failures distinctly', () => {
    expect(classifyInitError(new Error("Failed to construct 'Worker': SecurityError"))).toBe(
      'WORKER_INITIALIZATION_FAILED'
    );
    expect(classifyInitError(new Error('WebAssembly.CompileError: invalid wasm binary'))).toBe(
      'WASM_INITIALIZATION_FAILED'
    );
    expect(classifyInitError(new Error('Pyodide micropip bootstrap failed'))).toBe(
      'PYODIDE_INITIALIZATION_FAILED'
    );
    expect(classifyInitError(new Error('FFmpeg core failed to load'))).toBe(
      'FFMPEG_INITIALIZATION_FAILED'
    );
    expect(classifyInitError(new Error('404 Not Found: /vendor/yt-dlp-wasm/dist/wheel.json'))).toBe(
      'ENGINE_ASSET_LOAD_FAILED'
    );
    expect(classifyInitError(new Error('EXTRACTION_PROXY_INVALID: bad url'))).toBe(
      'EXTRACTION_PROXY_INVALID'
    );
  });

  it('initializes in Client-only mode without corsProxy and omits corsProxyKey', async () => {
    vi.stubEnv('NEXT_PUBLIC_YTDLP_PROXY_URL', '');
    vi.stubEnv('NEXT_PUBLIC_YTDLP_PROXY_KEY', 'should-not-leak-or-pass');

    const factory = vi.fn(async (_opts: EngineOptions) => makeHandle());
    __setEngineFactoryForTest(factory);

    const result = await initializeClientEngine();
    expect(result.status).toBe('ready');
    expect(factory).toHaveBeenCalledTimes(1);
    const passedOptions = factory.mock.calls[0][0] as EngineOptions;
    expect('corsProxy' in passedOptions).toBe(false);
    expect('corsProxyKey' in passedOptions).toBe(false);

    const diag = getYtDlpRuntimeDiagnostics();
    expect(diag.proxy.requiredForEngineInit).toBe(false);
    expect(diag.proxy.configured).toBe(false);
    expect(diag.proxy.status).toBe('not-configured');
    expect(JSON.stringify(diag)).not.toContain('should-not-leak-or-pass');
  });

  it('rejects invalid NEXT_PUBLIC_YTDLP_PROXY_URL with EXTRACTION_PROXY_INVALID', async () => {
    vi.stubEnv('NEXT_PUBLIC_YTDLP_PROXY_URL', 'http://insecure.example.com/proxy');
    const factory = vi.fn(async () => makeHandle());
    __setEngineFactoryForTest(factory);

    const result = await initializeClientEngine();
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('EXTRACTION_PROXY_INVALID');
    expect(getExtractionProxyHost()).toBe('invalid-config');
    expect(factory).not.toHaveBeenCalled();
  });

  it('never leaks proxy keys or signed URL query strings in diagnostics or engine errors', async () => {
    vi.stubEnv('NEXT_PUBLIC_YTDLP_PROXY_URL', 'https://proxy.example.org');
    vi.stubEnv('NEXT_PUBLIC_YTDLP_PROXY_KEY', 'SUPER_SECRET_PROXY_KEY');
    __setEngineFactoryForTest(async () => {
      throw new Error('Asset fetch failed for https://cdn.example.org/file.wasm?sig=SECRET_TOKEN');
    });

    await initializeClientEngine();
    const diagJson = JSON.stringify(getYtDlpRuntimeDiagnostics());
    expect(diagJson).not.toContain('SUPER_SECRET_PROXY_KEY');
    expect(diagJson).not.toContain('SECRET_TOKEN');
    expect(diagJson).toContain('?[redacted]');
    expect(getClientEngineError()).not.toContain('SECRET_TOKEN');
  });

  it('resets engine cleanly when retrying after a transient failure', async () => {
    let calls = 0;
    __setEngineFactoryForTest(async () => {
      calls += 1;
      if (calls === 1) throw new Error('404 wheel.json');
      return makeHandle();
    });

    const first = await initializeClientEngine();
    expect(first.status).toBe('failed');
    expect(first.errorCode).toBe('ENGINE_ASSET_LOAD_FAILED');

    const second = await initializeClientEngine();
    expect(second.status).toBe('ready');
    expect(calls).toBe(2);
  });

  it('keeps engine ready when a per-source extraction error occurs', async () => {
    const handle = makeHandle();
    handle.extractInfo
      .mockRejectedValueOnce(new Error('HTTP Error 403: Forbidden'))
      .mockRejectedValueOnce(new Error('Blocked by CORS policy: No Access-Control-Allow-Origin'))
      .mockRejectedValueOnce(new Error('Unsupported URL: https://unknown.example/page'));
    __setEngineFactoryForTest(async () => handle);

    await expect(extractMediaInBrowser(CONTENT_URL)).rejects.toThrow(/SOURCE_ACCESS_DENIED/);
    expect(getClientEngineStatus()).toBe('ready');
    expect(getLastExtractorOutcome()).toBe('access-denied');
    expect(getLastExtractorErrorCode()).toBe('SOURCE_ACCESS_DENIED');

    await expect(extractMediaInBrowser(CONTENT_URL)).rejects.toThrow(/SOURCE_CORS_RESTRICTED/);
    expect(getClientEngineStatus()).toBe('ready');
    expect(getLastExtractorOutcome()).toBe('cors-restricted');
    expect(getLastExtractorErrorCode()).toBe('SOURCE_CORS_RESTRICTED');

    await expect(extractMediaInBrowser(CONTENT_URL)).rejects.toThrow(/SOURCE_UNSUPPORTED/);
    expect(getClientEngineStatus()).toBe('ready');
    expect(getLastExtractorOutcome()).toBe('unsupported');
    expect(getLastExtractorErrorCode()).toBe('SOURCE_UNSUPPORTED');
  });

  it('invalidates cached engine when network mode changes', async () => {
    const handle = makeHandle();
    __setEngineFactoryForTest(async () => handle);

    await initializeClientEngine();
    expect(getClientEngineStatus()).toBe('ready');

    setDownloadNetworkMode('server-assisted');
    await Promise.resolve();
    expect(handle.close).toHaveBeenCalled();
    expect(getClientEngineStatus()).toBe('idle');
  });
});

describe('YtDlpProvider error reporting & Client-only network guards', () => {
  beforeEach(async () => {
    vi.unstubAllEnvs();
    resetDownloadNetworkModeCache();
    setDownloadNetworkMode('client-only');
    __setEngineFactoryForTest(null);
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('location', { href: 'https://app.test/' });
    enableJspi();
    await resetClientEngine();
  });

  afterEach(async () => {
    __setEngineFactoryForTest(null);
    await resetClientEngine().catch(() => undefined);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    disableJspi();
  });

  it('returns CLIENT_ENGINE_UNSUPPORTED only when browser genuinely lacks JSPI', async () => {
    disableJspi();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const provider = new YtDlpProvider();

    const result = await provider.inspect(new URL(CONTENT_URL), new AbortController().signal);
    expect(result.inspection?.diagnostics.reasonCode).toBe('CLIENT_ENGINE_UNSUPPORTED');
    expect(result.policy.reasonMessage).toContain('JSPI');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does NOT report JSPI unsupported when engine initialization fails', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    __setEngineFactoryForTest(async () => {
      throw new Error('FFmpeg core initialization failed');
    });

    const provider = new YtDlpProvider();
    const result = await provider.inspect(new URL(CONTENT_URL), new AbortController().signal);

    expect(result.inspection?.diagnostics.reasonCode).toBe('FFMPEG_INITIALIZATION_FAILED');
    expect(result.policy.reasonMessage).toContain('supports JSPI');
    expect(result.policy.reasonMessage).not.toContain('lacks the WebAssembly JSPI');
    expect(getDownloadNetworkMode()).toBe('client-only');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never calls /api/downloader/* or /api/ytdlp-proxy in Client-only mode on source CORS errors', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const handle = makeHandle();
    handle.extractInfo.mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));
    __setEngineFactoryForTest(async () => handle);

    const provider = new YtDlpProvider();
    const result = await provider.inspect(new URL(CONTENT_URL), new AbortController().signal);

    expect(result.inspection?.diagnostics.reasonCode).toBe('SOURCE_CORS_RESTRICTED');
    expect(getClientEngineStatus()).toBe('ready');
    for (const call of fetchSpy.mock.calls) {
      const target = String(call[0]);
      expect(target).not.toContain('/api/downloader/inspect');
      expect(target).not.toContain('/api/downloader/fetch');
      expect(target).not.toContain('/api/ytdlp-proxy');
    }
  });
});
