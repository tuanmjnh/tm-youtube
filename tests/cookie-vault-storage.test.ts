import { beforeEach, describe, expect, it } from 'vitest';
import {
  __resetCookieVaultForTest,
  __setCookieVaultStorageForTest,
  CookieVaultError,
  decryptCookieJar,
  deleteCookieVault,
  encryptCookieJar,
  generateDeviceKey,
  getCookieJarForEngine,
  getCookieVaultRevision,
  getCookieVaultSnapshot,
  importCookieJar,
  lockCookieVault,
  unlockCookieVault,
  type CookieVaultStorage,
} from '@/modules/youtube/cookieVault/localCookieVault';
import type { LocalCookieVaultRecord } from '@/storage/db/mediaDb';

const HEADER = '# Netscape HTTP Cookie File';
const SECRET = 'TOP-SECRET-SESSION-VALUE';

const COOKIE_TEXT = [
  HEADER,
  `.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\t${SECRET}`,
  `.google.com\tTRUE\t/\tTRUE\t1893456000\tSAPISID\t${SECRET}-2`,
  `.example.com\tTRUE\t/\tTRUE\t1893456000\tTRACKER\tDROP-ME`,
].join('\n');

function createMemoryStorage(): CookieVaultStorage & { peek: () => { record?: LocalCookieVaultRecord; key?: CryptoKey } } {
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
    peek: () => ({ record, key }),
  };
}

async function expectVaultError(promise: Promise<unknown>, code: string) {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(CookieVaultError);
  expect((caught as CookieVaultError).code).toBe(code);
}

describe('local cookie vault', () => {
  beforeEach(() => {
    __resetCookieVaultForTest();
    __setCookieVaultStorageForTest(createMemoryStorage());
  });

  it('keeps a session-only jar in memory and filters unrelated domains', async () => {
    const result = await importCookieJar(COOKIE_TEXT, 'session');
    expect(result).toMatchObject({ mode: 'session', degraded: false, rowCount: 2 });

    const jar = await getCookieJarForEngine();
    expect(jar).toContain('SID');
    expect(jar).not.toContain('TRACKER');

    const snapshot = await getCookieVaultSnapshot();
    expect(snapshot.status).toBe('session-only');
    expect(snapshot.mode).toBe('session');
    expect(snapshot.importedRowCount).toBe(2);

    lockCookieVault();
    expect(await getCookieJarForEngine()).toBeUndefined();
    expect((await getCookieVaultSnapshot()).status).toBe('not-configured');
  });

  it('stores only ciphertext and reports locked/unlocked states', async () => {
    const storage = createMemoryStorage();
    __setCookieVaultStorageForTest(storage);

    await importCookieJar(COOKIE_TEXT, 'device');
    const stored = storage.peek().record;
    expect(stored).toBeDefined();
    expect(stored?.protectionMode).toBe('device-key');
    expect(new TextDecoder().decode(stored?.ciphertext)).not.toContain(SECRET);

    expect((await getCookieVaultSnapshot()).status).toBe('saved-unlocked');

    lockCookieVault();
    expect((await getCookieVaultSnapshot()).status).toBe('saved-locked');
    await expectVaultError(getCookieJarForEngine(), 'COOKIE_VAULT_LOCKED');

    await unlockCookieVault();
    expect((await getCookieVaultSnapshot()).status).toBe('saved-unlocked');
    expect(await getCookieJarForEngine()).toContain(SECRET);

    const revisionBefore = getCookieVaultRevision();
    await deleteCookieVault();
    expect((await getCookieVaultSnapshot()).status).toBe('not-configured');
    expect(storage.peek().record).toBeUndefined();
    expect(storage.peek().key).toBeUndefined();
    expect(getCookieVaultRevision()).toBeGreaterThan(revisionBefore);
  });

  it('uses a fresh IV and ciphertext on every save', async () => {
    const storage = createMemoryStorage();
    __setCookieVaultStorageForTest(storage);

    await importCookieJar(COOKIE_TEXT, 'device');
    const first = storage.peek().record;

    await importCookieJar(COOKIE_TEXT, 'device');
    const second = storage.peek().record;

    expect(first?.iv).not.toEqual(second?.iv);
    expect(new Uint8Array(first!.ciphertext)).not.toEqual(new Uint8Array(second!.ciphertext));
  });

  it('fails closed on tampered ciphertext or the wrong key', async () => {
    const storage = createMemoryStorage();
    __setCookieVaultStorageForTest(storage);
    await importCookieJar(COOKIE_TEXT, 'device');

    const record = storage.peek().record!;
    const tampered = new Uint8Array(record.ciphertext.slice(0));
    tampered[0] ^= 0xff;

    const key = storage.peek().key!;
    await expect(
      decryptCookieJar(key, { ciphertext: tampered.buffer as ArrayBuffer, iv: record.iv })
    ).rejects.toBeTruthy();

    const wrongKey = await generateDeviceKey();
    await expect(decryptCookieJar(wrongKey, record)).rejects.toBeTruthy();
  });

  it('degrades to session-only when the device key cannot be persisted', async () => {
    const failing: CookieVaultStorage = {
      getRecord: async () => undefined,
      putRecord: async () => {
        throw new Error('DataCloneError');
      },
      getKey: async () => undefined,
      putKey: async () => {
        throw new Error('DataCloneError');
      },
      clear: async () => undefined,
    };
    __setCookieVaultStorageForTest(failing);

    const result = await importCookieJar(COOKIE_TEXT, 'device');
    expect(result.mode).toBe('session');
    expect(result.degraded).toBe(true);
    expect(await getCookieJarForEngine()).toContain(SECRET);
    expect((await getCookieVaultSnapshot()).status).toBe('session-only');
  });

  it('round-trips a jar through AES-GCM', async () => {
    const key = await generateDeviceKey();
    const { ciphertext, iv } = await encryptCookieJar(key, COOKIE_TEXT);
    await expect(decryptCookieJar(key, { ciphertext, iv })).resolves.toBe(COOKIE_TEXT);
  });

  it('reports needs-attention when the record exists but its key is gone', async () => {
    const storage = createMemoryStorage();
    __setCookieVaultStorageForTest(storage);
    await importCookieJar(COOKIE_TEXT, 'device');

    const record = storage.peek().record!;
    const keyless: CookieVaultStorage = {
      ...createMemoryStorage(),
      getRecord: async () => record,
      getKey: async () => undefined,
    };
    __setCookieVaultStorageForTest(keyless);

    expect((await getCookieVaultSnapshot()).status).toBe('needs-attention');
    await expectVaultError(unlockCookieVault(), 'COOKIE_VAULT_STORAGE_UNAVAILABLE');
  });
});
