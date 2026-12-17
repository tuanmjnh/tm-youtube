import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractMediaInBrowser,
  getLastExtractorOutcome,
  resetClientEngine,
  __setEngineFactoryForTest,
  type EngineOptions,
} from '@/modules/downloader/extractors/ytDlpClient';
import {
  __resetCookieVaultForTest,
  __setCookieVaultStorageForTest,
  deleteCookieVault,
  importCookieJar,
  lockCookieVault,
  type CookieVaultStorage,
} from '@/modules/youtube/cookieVault/localCookieVault';
import { setDownloadNetworkMode } from '@/modules/downloader/policies/networkMode';
import type { LocalCookieVaultRecord } from '@/storage/db/mediaDb';

const HEADER = '# Netscape HTTP Cookie File';
const VIDEO_URL = 'https://www.youtube.com/watch?v=abcdefghijk';

const JAR_A = `${HEADER}\n.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\tJAR-A-SECRET\n`;
const JAR_B = `${HEADER}\n.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\tJAR-B-SECRET\n`;

function createMemoryStorage(): CookieVaultStorage {
  let record: LocalCookieVaultRecord | undefined;
  let key: CryptoKey | undefined;
  return {
    getRecord: async () => (record ? structuredClone(record) : undefined),
    putRecord: async (next) => {
      record = structuredClone(next);
    },
    getKey: async () => key,
    putKey: async (next) => {
      key = next;
    },
    clear: async () => {
      record = undefined;
      key = undefined;
    },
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

function disableJspi() {
  Object.defineProperty(WebAssembly, 'Suspending', { configurable: true, value: undefined });
  Object.defineProperty(WebAssembly, 'promising', { configurable: true, value: undefined });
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

describe('ytDlpClient cookie vault integration', () => {
  beforeEach(async () => {
    __resetCookieVaultForTest();
    __setCookieVaultStorageForTest(createMemoryStorage());
    __setEngineFactoryForTest(null);
    // These tests build the engine directly; the policy gate for the proxy route
    // is covered in downloader-network-mode.test.ts.
    setDownloadNetworkMode('server-assisted');
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('location', { href: 'https://app.test/' });
    enableJspi();
    await resetClientEngine();
  });

  afterEach(async () => {
    __setEngineFactoryForTest(null);
    await resetClientEngine().catch(() => undefined);
    vi.unstubAllGlobals();
    disableJspi();
  });

  it('initializes without a cookies option when the vault is empty', async () => {
    const factory = vi.fn(async (_options: EngineOptions) => makeHandle());
    __setEngineFactoryForTest(factory);

    await extractMediaInBrowser(VIDEO_URL);

    expect(factory).toHaveBeenCalledTimes(1);
    expect('cookies' in (factory.mock.calls[0][0] as EngineOptions)).toBe(false);
  });

  it('passes a session-only jar to the engine', async () => {
    await importCookieJar(JAR_A, 'session');
    const factory = vi.fn(async (_options: EngineOptions) => makeHandle());
    __setEngineFactoryForTest(factory);

    await extractMediaInBrowser(VIDEO_URL);

    expect((factory.mock.calls[0][0] as EngineOptions).cookies).toContain('JAR-A-SECRET');
  });

  it('passes a decrypted device jar to the engine', async () => {
    await importCookieJar(JAR_A, 'device');
    const factory = vi.fn(async (_options: EngineOptions) => makeHandle());
    __setEngineFactoryForTest(factory);

    await extractMediaInBrowser(VIDEO_URL);

    expect((factory.mock.calls[0][0] as EngineOptions).cookies).toContain('JAR-A-SECRET');
  });

  it('does not initialize silently without cookies when the saved vault is locked', async () => {
    await importCookieJar(JAR_A, 'device');
    lockCookieVault();
    const factory = vi.fn(async (_options: EngineOptions) => makeHandle());
    __setEngineFactoryForTest(factory);

    await expect(extractMediaInBrowser(VIDEO_URL)).rejects.toThrow(/COOKIE_VAULT_LOCKED/);
    expect(factory).not.toHaveBeenCalled();
  });

  it('creates only one engine for concurrent calls', async () => {
    let resolveFactory: (handle: ReturnType<typeof makeHandle>) => void = () => undefined;
    const factory = vi.fn(
      () =>
        new Promise<ReturnType<typeof makeHandle>>((resolve) => {
          resolveFactory = resolve;
        })
    );
    __setEngineFactoryForTest(factory);

    const first = extractMediaInBrowser(VIDEO_URL);
    const second = extractMediaInBrowser(VIDEO_URL);
    await vi.waitFor(() => expect(factory).toHaveBeenCalledTimes(1));

    const handle = makeHandle();
    resolveFactory(handle);
    await Promise.all([first, second]);
  });

  it('closes an engine that finishes starting after a reset', async () => {
    let resolveFactory: (handle: ReturnType<typeof makeHandle>) => void = () => undefined;
    const factory = vi.fn(
      () =>
        new Promise<ReturnType<typeof makeHandle>>((resolve) => {
          resolveFactory = resolve;
        })
    );
    __setEngineFactoryForTest(factory);

    const extraction = extractMediaInBrowser(VIDEO_URL);
    await vi.waitFor(() => expect(factory).toHaveBeenCalled());
    const reset = resetClientEngine();
    const handle = makeHandle();
    resolveFactory(handle);

    await expect(extraction).rejects.toThrow(/CLIENT_ENGINE_RESET/);
    await reset;
    expect(handle.close).toHaveBeenCalled();
  });

  it('rebuilds with the new jar when cookies change during initialization', async () => {
    await importCookieJar(JAR_A, 'session');

    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    const handles: Array<ReturnType<typeof makeHandle>> = [];
    const optionsSeen: EngineOptions[] = [];
    __setEngineFactoryForTest(async (options) => {
      optionsSeen.push(options);
      await gate;
      const handle = makeHandle();
      handles.push(handle);
      return handle;
    });

    const extraction = extractMediaInBrowser(VIDEO_URL);
    await importCookieJar(JAR_B, 'session');
    openGate();
    await extraction;

    expect(optionsSeen).toHaveLength(2);
    expect(optionsSeen[0].cookies).toContain('JAR-A-SECRET');
    expect(optionsSeen[1].cookies).toContain('JAR-B-SECRET');
    expect(handles[0].close).toHaveBeenCalled();
  });

  it('closes the old engine on replace/delete and the next engine follows the vault', async () => {
    await importCookieJar(JAR_A, 'session');
    const oldHandle = makeHandle();
    let call = 0;
    const factory = vi.fn(async (_options: EngineOptions) => (call++ === 0 ? oldHandle : makeHandle()));
    __setEngineFactoryForTest(factory);

    await extractMediaInBrowser(VIDEO_URL);
    await importCookieJar(JAR_B, 'session');
    await Promise.resolve();
    await Promise.resolve();
    expect(oldHandle.close).toHaveBeenCalled();

    await extractMediaInBrowser(VIDEO_URL);
    expect((factory.mock.calls[1][0] as EngineOptions).cookies).toContain('JAR-B-SECRET');

    await deleteCookieVault();
    await Promise.resolve();
    await extractMediaInBrowser(VIDEO_URL);
    expect('cookies' in (factory.mock.calls[2][0] as EngineOptions)).toBe(false);
  });

  it('reports bot challenges distinctly from auth-required errors', async () => {
    const handle = makeHandle();
    handle.extractInfo.mockRejectedValueOnce(
      new Error("Sign in to confirm you're not a bot. Use --cookies-from-browser.")
    );
    __setEngineFactoryForTest(async () => handle);

    await expect(extractMediaInBrowser(VIDEO_URL)).rejects.toThrow(/^YOUTUBE_BOT_CHALLENGE/);
    expect(getLastExtractorOutcome()).toBe('bot-challenge');
  });

  it('reports login-required errors as auth-required and success as success', async () => {
    const handle = makeHandle();
    __setEngineFactoryForTest(async () => handle);

    await extractMediaInBrowser(VIDEO_URL);
    expect(getLastExtractorOutcome()).toBe('success');

    await resetClientEngine();
    handle.extractInfo.mockRejectedValueOnce(new Error('ERROR: Login required'));
    await expect(extractMediaInBrowser(VIDEO_URL)).rejects.toThrow(/^YOUTUBE_AUTH_REQUIRED/);
    expect(getLastExtractorOutcome()).toBe('auth-required');
  });

  it('fails as unsupported before creating an engine when JSPI is missing', async () => {
    disableJspi();
    const factory = vi.fn(async (_options: EngineOptions) => makeHandle());
    __setEngineFactoryForTest(factory);

    await expect(extractMediaInBrowser(VIDEO_URL)).rejects.toThrow(/CLIENT_ENGINE_UNSUPPORTED/);
    expect(factory).not.toHaveBeenCalled();
  });
});
