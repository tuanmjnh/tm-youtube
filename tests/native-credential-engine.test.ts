import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AndroidWebMessagePort } from '@/modules/platform/androidNativeBridge';

const getCookieJarForEngine = vi.fn(async (): Promise<string | undefined> => 'WEB-JAR-SECRET');
const getCookieVaultRevision = vi.fn(() => 0);
const subscribeCookieVault = vi.fn((_listener: () => void) => () => undefined);

vi.mock('@/modules/youtube/cookieVault/localCookieVault', () => {
  class CookieVaultError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(`${code}: ${message}`);
      this.name = 'CookieVaultError';
      this.code = code;
    }
  }
  return {
    CookieVaultError,
    getCookieJarForEngine: () => getCookieJarForEngine(),
    getCookieVaultRevision: () => getCookieVaultRevision(),
    subscribeCookieVault: (listener: () => void) => subscribeCookieVault(listener),
  };
});

type Handler = (req: Record<string, unknown>) => Record<string, unknown> | null;

function createMockPort(handler: Handler) {
  let listener: ((event: { data: string; origin?: string }) => void) | null = null;
  const sent: Array<Record<string, unknown>> = [];
  const port: AndroidWebMessagePort = {
    addEventListener(_type, cb) {
      listener = cb;
    },
    removeEventListener(_type, cb) {
      if (listener === cb) listener = null;
    },
    postMessage(raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      sent.push(parsed);
      const reply = handler(parsed);
      if (reply && listener) {
        queueMicrotask(() => listener?.({ data: JSON.stringify(reply) }));
      }
    },
  };
  return {
    port,
    sent,
    emit(payload: unknown) {
      listener?.({ data: JSON.stringify(payload) });
    },
  };
}

function nativeCaps() {
  return {
    platform: 'android-native',
    nativePlayback: true,
    nativeCredentialVault: true,
    nativeCredentialUse: 'one-shot-js-memory',
    mediaSession: true,
    backgroundAudio: true,
    protocolVersion: 1,
  };
}

function makeHandle() {
  return {
    extractInfo: vi.fn(async () => ({
      title: 'Test video',
      formats: [
        {
          format_id: '140',
          ext: 'm4a',
          acodec: 'mp4a.40.2',
          vcodec: 'none',
          url: 'https://media.test/audio.m4a',
        },
      ],
    })),
    download: vi.fn(async () => []),
    close: vi.fn(async () => undefined),
  };
}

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

const VIDEO_URL = 'https://www.youtube.com/watch?v=abcdefghijk';

describe('native credential release into the extractor', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    // The engine builds its CORS proxy option here; the proxy policy gate is
    // covered in downloader-network-mode.test.ts.
    const { setDownloadNetworkMode } = await import('@/modules/downloader/policies/networkMode');
    setDownloadNetworkMode('server-assisted');
    getCookieJarForEngine.mockResolvedValue('WEB-JAR-SECRET');
    getCookieVaultRevision.mockReturnValue(0);
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('location', { href: 'https://app.test/' });
    enableJspi();
    const { resetClientEngine, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    __setEngineFactoryForTest(null);
    await resetClientEngine();
  });

  afterEach(async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { resetClientEngine, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    __setEngineFactoryForTest(null);
    await resetClientEngine().catch(() => undefined);
    androidNativeBridge.__setTransportForTest(null);
    vi.unstubAllGlobals();
    disableJspi();
  });

  it('releases the jar from the native vault and never reads the Web vault', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { extractMediaInBrowser, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    const mock = createMockPort((req) => {
      if (req.type === 'GET_PLATFORM_CAPABILITIES') {
        return { protocolVersion: 1, requestId: req.requestId, ok: true, payload: nativeCaps() };
      }
      if (req.type === 'RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE') {
        return {
          protocolVersion: 1,
          requestId: req.requestId,
          ok: true,
          payload: { jar: 'NATIVE-JAR-SECRET', revision: 7 },
        };
      }
      return null;
    });
    androidNativeBridge.__setTransportForTest(mock.port);
    await androidNativeBridge.initialize();

    const factory = vi.fn(async (_options: Record<string, unknown>) => makeHandle());
    __setEngineFactoryForTest(factory);

    await extractMediaInBrowser(VIDEO_URL);

    expect(getCookieJarForEngine).not.toHaveBeenCalled();
    expect(mock.sent.some((m) => m.type === 'RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE')).toBe(true);
    expect(factory.mock.calls[0][0].cookies).toBe('NATIVE-JAR-SECRET');
  });

  it('extracts without cookies when the native vault is not configured', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { extractMediaInBrowser, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    const mock = createMockPort((req) => {
      if (req.type === 'GET_PLATFORM_CAPABILITIES') {
        return { protocolVersion: 1, requestId: req.requestId, ok: true, payload: nativeCaps() };
      }
      return {
        protocolVersion: 1,
        requestId: req.requestId,
        ok: false,
        errorCode: 'NOT_CONFIGURED',
        errorMessage: 'NOT_CONFIGURED',
      };
    });
    androidNativeBridge.__setTransportForTest(mock.port);
    await androidNativeBridge.initialize();

    const factory = vi.fn(async (_options: Record<string, unknown>) => makeHandle());
    __setEngineFactoryForTest(factory);

    await extractMediaInBrowser(VIDEO_URL);

    expect(getCookieJarForEngine).not.toHaveBeenCalled();
    expect('cookies' in factory.mock.calls[0][0]).toBe(false);
  });

  it('fails with COOKIE_VAULT_LOCKED and never starts the engine when the vault is locked', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { extractMediaInBrowser, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    const mock = createMockPort((req) => {
      if (req.type === 'GET_PLATFORM_CAPABILITIES') {
        return { protocolVersion: 1, requestId: req.requestId, ok: true, payload: nativeCaps() };
      }
      return {
        protocolVersion: 1,
        requestId: req.requestId,
        ok: false,
        errorCode: 'CREDENTIAL_LOCKED',
        errorMessage: 'CREDENTIAL_LOCKED',
      };
    });
    androidNativeBridge.__setTransportForTest(mock.port);
    await androidNativeBridge.initialize();

    const factory = vi.fn(async () => makeHandle());
    __setEngineFactoryForTest(factory);

    await expect(extractMediaInBrowser(VIDEO_URL)).rejects.toThrow(/COOKIE_VAULT_LOCKED/);
    expect(factory).not.toHaveBeenCalled();
  });

  it('reports a re-import requirement distinctly', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { extractMediaInBrowser, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    const mock = createMockPort((req) => {
      if (req.type === 'GET_PLATFORM_CAPABILITIES') {
        return { protocolVersion: 1, requestId: req.requestId, ok: true, payload: nativeCaps() };
      }
      return {
        protocolVersion: 1,
        requestId: req.requestId,
        ok: false,
        errorCode: 'NEEDS_REIMPORT',
        errorMessage: 'NEEDS_REIMPORT',
      };
    });
    androidNativeBridge.__setTransportForTest(mock.port);
    await androidNativeBridge.initialize();
    __setEngineFactoryForTest(async () => makeHandle());

    await expect(extractMediaInBrowser(VIDEO_URL)).rejects.toThrow(/COOKIE_VAULT_NEEDS_REIMPORT/);
  });

  it('closes the engine when the native vault revision changes', async () => {
    const { androidNativeBridge } = await import('@/modules/platform/androidNativeBridge');
    const { extractMediaInBrowser, __setEngineFactoryForTest } = await import(
      '@/modules/downloader/extractors/ytDlpClient'
    );
    const mock = createMockPort((req) => {
      if (req.type === 'GET_PLATFORM_CAPABILITIES') {
        return { protocolVersion: 1, requestId: req.requestId, ok: true, payload: nativeCaps() };
      }
      return {
        protocolVersion: 1,
        requestId: req.requestId,
        ok: true,
        payload: { jar: 'NATIVE-JAR-SECRET', revision: 3 },
      };
    });
    androidNativeBridge.__setTransportForTest(mock.port);
    await androidNativeBridge.initialize();

    const handle = makeHandle();
    __setEngineFactoryForTest(async () => handle);
    await extractMediaInBrowser(VIDEO_URL);

    mock.emit({
      protocolVersion: 1,
      event: 'NATIVE_VAULT_STATUS_CHANGED',
      payload: { validationStatus: 'locked', revision: 4 },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(handle.close).toHaveBeenCalled();
  });
});
