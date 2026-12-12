/**
 * Local Cookie Vault: the only place that holds the decrypted YouTube cookie jar.
 *
 * Plaintext exists as a module-private string and is handed to the WASM engine
 * through `getCookieJarForEngine()`. It is never put in React/Zustand state,
 * localStorage, logs, or the exported snapshot. Only the aggregate metadata and
 * the AES-GCM ciphertext reach IndexedDB.
 */
import {
  db,
  type LocalCookieVaultKeyRecord,
  type LocalCookieVaultRecord,
} from '@/storage/db/mediaDb';
import {
  parseNetscapeCookieFile,
  type CookieFileSummary,
} from '@/modules/youtube/cookieVault/netscapeCookies';

const VAULT_ID = 'youtube-session-v1';

export type CookieVaultErrorCode =
  | 'COOKIE_VAULT_LOCKED'
  | 'COOKIE_VAULT_DECRYPT_FAILED'
  | 'COOKIE_VAULT_STORAGE_UNAVAILABLE'
  | 'COOKIE_VAULT_NOT_CONFIGURED'
  | 'COOKIE_VAULT_NEEDS_REIMPORT';

export class CookieVaultError extends Error {
  readonly code: CookieVaultErrorCode;

  constructor(code: CookieVaultErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'CookieVaultError';
    this.code = code;
  }
}

export type CookieVaultStatus =
  | 'not-configured'
  | 'session-only'
  | 'saved-locked'
  | 'saved-unlocked'
  | 'needs-attention';

export interface CookieVaultSnapshot {
  status: CookieVaultStatus;
  revision: number;
  mode: 'session' | 'device' | null;
  importedRowCount: number;
  relevantDomainCount: number;
  expiredRowCount: number;
  updatedAt: number | null;
  storageAvailable: boolean;
}

export interface CookieVaultImportResult {
  mode: 'session' | 'device';
  /** True when persistent storage failed and the jar was kept in memory instead. */
  degraded: boolean;
  rowCount: number;
  relevantDomainCount: number;
  expiredRowCount: number;
}

export interface CookieVaultStorage {
  getRecord(): Promise<LocalCookieVaultRecord | undefined>;
  putRecord(record: LocalCookieVaultRecord): Promise<void>;
  getKey(): Promise<CryptoKey | undefined>;
  putKey(key: CryptoKey): Promise<void>;
  clear(): Promise<void>;
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function hasWebCrypto(): boolean {
  return typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined';
}

const dexieStorage: CookieVaultStorage = {
  getRecord: async () => {
    if (!hasIndexedDb()) return undefined;
    return db.localCookieVault.get(VAULT_ID);
  },
  putRecord: async (record) => {
    await db.localCookieVault.put(record);
  },
  getKey: async () => {
    if (!hasIndexedDb()) return undefined;
    const row = await db.localCookieVaultKeys.get(VAULT_ID);
    return row?.key;
  },
  putKey: async (key) => {
    await db.localCookieVaultKeys.put({ id: VAULT_ID, key });
  },
  clear: async () => {
    if (!hasIndexedDb()) return;
    await db.localCookieVault.delete(VAULT_ID);
    await db.localCookieVaultKeys.delete(VAULT_ID);
  },
};

let storage: CookieVaultStorage = dexieStorage;

let sessionJar: string | null = null;
let unlockedJar: string | null = null;
let sessionMeta: Pick<
  CookieVaultImportResult,
  'rowCount' | 'relevantDomainCount' | 'expiredRowCount'
> | null = null;
let sessionUpdatedAt: number | null = null;
let revision = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function bumpRevision(): void {
  revision += 1;
  notify();
}

export function subscribeCookieVault(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCookieVaultRevision(): number {
  return revision;
}

export async function generateDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptCookieJar(
  key: CryptoKey,
  jarText: string
): Promise<{ ciphertext: ArrayBuffer; iv: Uint8Array }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(jarText)
  );
  return { ciphertext, iv };
}

export async function decryptCookieJar(
  key: CryptoKey,
  record: Pick<LocalCookieVaultRecord, 'ciphertext' | 'iv'>
): Promise<string> {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: record.iv as BufferSource },
    key,
    record.ciphertext
  );
  return new TextDecoder().decode(plaintext);
}

async function clearPersisted(): Promise<void> {
  await storage.clear().catch(() => undefined);
}

function toRecord(
  summary: CookieFileSummary,
  ciphertext: ArrayBuffer,
  iv: Uint8Array,
  nextRevision: number
): LocalCookieVaultRecord {
  const now = Date.now();
  return {
    id: VAULT_ID,
    format: 'netscape',
    encryption: 'AES-GCM',
    ciphertext,
    iv,
    protectionMode: 'device-key',
    createdAt: now,
    updatedAt: now,
    importedRowCount: summary.rowCount,
    relevantDomainCount: summary.relevantDomainCount,
    expiredRowCount: summary.expiredRowCount,
    vaultRevision: nextRevision,
  };
}

export async function importCookieJar(
  text: string,
  mode: 'session' | 'device'
): Promise<CookieVaultImportResult> {
  const summary = parseNetscapeCookieFile(text);
  const counts = {
    rowCount: summary.rowCount,
    relevantDomainCount: summary.relevantDomainCount,
    expiredRowCount: summary.expiredRowCount,
  };

  if (mode === 'session') {
    await clearPersisted();
    sessionJar = summary.jarText;
    unlockedJar = null;
    sessionMeta = counts;
    sessionUpdatedAt = Date.now();
    bumpRevision();
    return { mode: 'session', degraded: false, ...counts };
  }

  if (!hasWebCrypto()) {
    sessionJar = summary.jarText;
    unlockedJar = null;
    sessionMeta = counts;
    sessionUpdatedAt = Date.now();
    bumpRevision();
    return { mode: 'session', degraded: true, ...counts };
  }

  try {
    const key = await generateDeviceKey();
    const { ciphertext, iv } = await encryptCookieJar(key, summary.jarText);
    await clearPersisted();
    await storage.putKey(key);
    await storage.putRecord(toRecord(summary, ciphertext, iv, revision + 1));
  } catch {
    // Structured cloning of CryptoKey, quota, or IndexedDB can fail on some engines.
    await clearPersisted();
    sessionJar = summary.jarText;
    unlockedJar = null;
    sessionMeta = counts;
    sessionUpdatedAt = Date.now();
    bumpRevision();
    return { mode: 'session', degraded: true, ...counts };
  }

  sessionJar = null;
  unlockedJar = summary.jarText;
  sessionMeta = null;
  sessionUpdatedAt = null;
  bumpRevision();
  return { mode: 'device', degraded: false, ...counts };
}

export async function unlockCookieVault(): Promise<void> {
  const record = await storage.getRecord().catch(() => undefined);
  if (!record) {
    throw new CookieVaultError('COOKIE_VAULT_NOT_CONFIGURED', 'No saved cookie vault was found.');
  }
  const key = await storage.getKey().catch(() => undefined);
  if (!key) {
    throw new CookieVaultError(
      'COOKIE_VAULT_STORAGE_UNAVAILABLE',
      'The saved encryption key is unavailable. Import the cookies again.'
    );
  }
  try {
    unlockedJar = await decryptCookieJar(key, record);
  } catch {
    throw new CookieVaultError(
      'COOKIE_VAULT_DECRYPT_FAILED',
      'The saved cookie vault could not be decrypted. Import the cookies again.'
    );
  }
  bumpRevision();
}

/** Clears both the session copy and the in-memory decrypted copy. */
export function lockCookieVault(): void {
  sessionJar = null;
  unlockedJar = null;
  sessionMeta = null;
  sessionUpdatedAt = null;
  bumpRevision();
}

export async function deleteCookieVault(): Promise<void> {
  await clearPersisted();
  sessionJar = null;
  unlockedJar = null;
  sessionMeta = null;
  sessionUpdatedAt = null;
  bumpRevision();
}

/**
 * Cookie string for `createYtDlp({ cookies })`. Returns undefined when nothing is
 * configured; throws when a persisted jar exists but is locked, so the extractor
 * never silently runs without the credentials the user expects.
 */
export async function getCookieJarForEngine(): Promise<string | undefined> {
  if (sessionJar) return sessionJar;
  if (unlockedJar) return unlockedJar;

  const record = await storage.getRecord().catch(() => undefined);
  if (record) {
    throw new CookieVaultError(
      'COOKIE_VAULT_LOCKED',
      'Unlock the saved YouTube cookies before using the client extractor.'
    );
  }
  return undefined;
}

export async function getCookieVaultSnapshot(): Promise<CookieVaultSnapshot> {
  const record = await storage.getRecord().catch(() => undefined);
  const key = record ? await storage.getKey().catch(() => undefined) : undefined;

  let status: CookieVaultStatus;
  if (record) {
    status = !key ? 'needs-attention' : unlockedJar ? 'saved-unlocked' : 'saved-locked';
  } else if (sessionJar) {
    status = 'session-only';
  } else {
    status = 'not-configured';
  }

  return {
    status,
    revision,
    mode: record ? 'device' : sessionJar ? 'session' : null,
    importedRowCount: record ? record.importedRowCount : (sessionMeta?.rowCount ?? 0),
    relevantDomainCount: record
      ? record.relevantDomainCount
      : (sessionMeta?.relevantDomainCount ?? 0),
    expiredRowCount: record ? record.expiredRowCount : (sessionMeta?.expiredRowCount ?? 0),
    updatedAt: record?.updatedAt ?? sessionUpdatedAt,
    storageAvailable: hasIndexedDb() && hasWebCrypto(),
  };
}

/** Test seam: swap IndexedDB for an in-memory repository. */
export function __setCookieVaultStorageForTest(next: CookieVaultStorage | null): void {
  storage = next ?? dexieStorage;
}

/** Test seam: reset module state between cases. */
export function __resetCookieVaultForTest(): void {
  storage = dexieStorage;
  sessionJar = null;
  unlockedJar = null;
  sessionMeta = null;
  sessionUpdatedAt = null;
  revision = 0;
}
