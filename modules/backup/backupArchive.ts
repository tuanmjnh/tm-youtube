/**
 * Versioned local backup for TM-Youtube.
 *
 * Why this exists: browser storage is origin-scoped. Data saved in the Web/PWA
 * deployment (for example `https://tm-youtube.vercel.app`) does not appear in the
 * bundled Android APK, whose origin is `https://appassets.androidplatform.net`.
 * This module exports and imports the user's own data across those origins.
 *
 * What is never exported: encrypted cookie vault rows, Google account/channel
 * cache, Android vault material, runtime engine caches, and any credential.
 */

export const BACKUP_APP_ID = 'tm-youtube';
export const BACKUP_SCHEMA_VERSION = 1;

/** Refuse very large archives instead of freezing the browser. */
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const MAX_ROWS_PER_TABLE = 200_000;

/** Tables that hold user data and survive a reinstall or an origin change. */
export const BACKUP_TABLES = [
  'tracks',
  'playlists',
  'playlistItems',
  'history',
  'favorites',
  'youtubeBookmarks',
  'podcastFeeds',
  'providerConfigs',
  'appSettings',
  'playbackState',
] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number];

/**
 * Deliberately excluded:
 * - `localCookieVault*`: encrypted credentials. Never leave the device.
 * - `google*`: account identity and API cache, rebuilt by signing in again.
 * - `downloadJobs`: point at OPFS files that only exist on the old device.
 * - `runtimeStates` / `runtimeAssets`: engine cache, rebuilt on first use.
 */
export const BACKUP_EXCLUDED_TABLES = [
  'localCookieVault',
  'localCookieVaultKeys',
  'googleAccounts',
  'googleYouTubeChannels',
  'googleYouTubeSubscriptions',
  'googleYouTubePlaylists',
  'googleYouTubePlaylistItems',
  'googleDataCacheMeta',
  'downloadJobs',
  'runtimeStates',
  'runtimeAssets',
] as const;

export type BackupErrorCode =
  | 'TOO_LARGE'
  | 'INVALID_JSON'
  | 'NOT_A_BACKUP'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_SHAPE'
  | 'TOO_MANY_ROWS';

export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'BackupError';
    this.code = code;
  }
}

export interface BackupManifest {
  appId: typeof BACKUP_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  /** Media files are not part of this archive; say so in the file itself. */
  includesMediaFiles: false;
  rowCounts: Partial<Record<BackupTableName, number>>;
}

export interface BackupArchive {
  manifest: BackupManifest;
  tables: Partial<Record<BackupTableName, Record<string, unknown>[]>>;
}

export interface BackupTableStore {
  readAll(table: BackupTableName): Promise<unknown[]>;
  writeRows(table: BackupTableName, rows: Record<string, unknown>[]): Promise<void>;
}

export interface RestoreReportRow {
  table: BackupTableName;
  written: number;
  kept: number;
  skipped: number;
}

export interface RestoreReport {
  written: number;
  kept: number;
  skipped: number;
  tables: RestoreReportRow[];
  issues: string[];
}

export interface ParseResult {
  archive: BackupArchive;
  /** Non-fatal notes: ignored tables, dropped malformed rows. */
  issues: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function rowKeyOf(table: BackupTableName, row: Record<string, unknown>): string | null {
  const field = table === 'appSettings' ? 'key' : 'id';
  const value = row[field];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function rowVersionOf(row: Record<string, unknown>): number {
  for (const field of ['updatedAt', 'createdAt', 'addedAt', 'playedAt']) {
    const value = row[field];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return 0;
}

/** Drops rows without a usable primary key or with a non-string key. */
function sanitizeRows(
  table: BackupTableName,
  rows: unknown[]
): { rows: Record<string, unknown>[]; dropped: number } {
  const result: Record<string, unknown>[] = [];
  let dropped = 0;
  for (const row of rows) {
    if (!isRecord(row) || rowKeyOf(table, row) === null) {
      dropped += 1;
      continue;
    }
    result.push(row);
  }
  return { rows: result, dropped };
}

export async function createBackup(
  store: BackupTableStore,
  now: Date = new Date()
): Promise<{ archive: BackupArchive; issues: string[] }> {
  const issues: string[] = [];
  const tables: Partial<Record<BackupTableName, Record<string, unknown>[]>> = {};
  const rowCounts: Partial<Record<BackupTableName, number>> = {};

  for (const table of BACKUP_TABLES) {
    const { rows, dropped } = sanitizeRows(table, await store.readAll(table));
    if (dropped > 0) issues.push(`${table}: dropped ${dropped} malformed row(s).`);
    tables[table] = rows;
    rowCounts[table] = rows.length;
  }

  return {
    archive: {
      manifest: {
        appId: BACKUP_APP_ID,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: now.toISOString(),
        includesMediaFiles: false,
        rowCounts,
      },
      tables,
    },
    issues,
  };
}

export function serializeBackup(archive: BackupArchive): string {
  return `${JSON.stringify(archive, null, 2)}\n`;
}

export function backupFileName(now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `tm-youtube-backup-${stamp}.json`;
}

export function parseBackup(input: string): ParseResult {
  if (typeof input !== 'string' || input.trim().length === 0) {
    throw new BackupError('INVALID_JSON', 'The backup file is empty.');
  }
  if (input.length > MAX_BACKUP_BYTES) {
    throw new BackupError('TOO_LARGE', 'The backup file is larger than 32 MB.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new BackupError('INVALID_JSON', 'The backup file is not valid JSON.');
  }
  if (!isRecord(parsed)) {
    throw new BackupError('INVALID_SHAPE', 'The backup file has no archive object.');
  }

  const manifest = parsed.manifest;
  if (!isRecord(manifest) || manifest.appId !== BACKUP_APP_ID) {
    throw new BackupError('NOT_A_BACKUP', 'This file is not a TM-Youtube backup.');
  }

  const version = manifest.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new BackupError('INVALID_SHAPE', 'The backup has no valid schema version.');
  }
  if (version > BACKUP_SCHEMA_VERSION) {
    throw new BackupError(
      'UNSUPPORTED_VERSION',
      `Backup schema ${version} is newer than this app supports (${BACKUP_SCHEMA_VERSION}).`
    );
  }

  const rawTables = parsed.tables;
  if (!isRecord(rawTables)) {
    throw new BackupError('INVALID_SHAPE', 'The backup has no tables object.');
  }

  const issues: string[] = [];
  const tables: Partial<Record<BackupTableName, Record<string, unknown>[]>> = {};

  for (const [name, value] of Object.entries(rawTables)) {
    if (!(BACKUP_TABLES as readonly string[]).includes(name)) {
      issues.push(`${name}: ignored (not part of a backup).`);
      continue;
    }
    const table = name as BackupTableName;
    if (!Array.isArray(value)) {
      issues.push(`${table}: ignored (not a list).`);
      continue;
    }
    if (value.length > MAX_ROWS_PER_TABLE) {
      throw new BackupError('TOO_MANY_ROWS', `${table} has too many rows.`);
    }
    const { rows, dropped } = sanitizeRows(table, value);
    if (dropped > 0) issues.push(`${table}: dropped ${dropped} malformed row(s).`);
    tables[table] = rows;
  }

  return {
    archive: {
      manifest: {
        appId: BACKUP_APP_ID,
        schemaVersion: version,
        exportedAt:
          typeof manifest.exportedAt === 'string'
            ? manifest.exportedAt
            : new Date(0).toISOString(),
        includesMediaFiles: false,
        rowCounts: isRecord(manifest.rowCounts)
          ? (manifest.rowCounts as Partial<Record<BackupTableName, number>>)
          : {},
      },
      tables,
    },
    issues,
  };
}

/**
 * Deterministic duplicate policy: a row is written only when it is new or
 * strictly newer than the stored row. Ties keep the stored row, so importing the
 * same archive twice changes nothing.
 */
export function planRestore(
  table: BackupTableName,
  existing: unknown[],
  incoming: Record<string, unknown>[]
): { writes: Record<string, unknown>[]; kept: number; skipped: number } {
  const current = new Map<string, Record<string, unknown>>();
  for (const row of existing) {
    if (!isRecord(row)) continue;
    const key = rowKeyOf(table, row);
    if (key) current.set(key, row);
  }

  const writes: Record<string, unknown>[] = [];
  let kept = 0;
  let skipped = 0;

  for (const row of incoming) {
    const key = rowKeyOf(table, row);
    if (!key) {
      skipped += 1;
      continue;
    }
    const stored = current.get(key);
    if (!stored) {
      writes.push(row);
      current.set(key, row);
      continue;
    }
    if (rowVersionOf(row) > rowVersionOf(stored)) {
      writes.push(row);
      current.set(key, row);
    } else {
      kept += 1;
    }
  }

  return { writes, kept, skipped };
}

/**
 * Upserts table by table. Every write is a primary-key put, so an interrupted
 * import leaves valid rows in place and running the same file again converges.
 */
export async function restoreBackup(
  archive: BackupArchive,
  store: BackupTableStore
): Promise<RestoreReport> {
  const report: RestoreReport = { written: 0, kept: 0, skipped: 0, tables: [], issues: [] };

  for (const table of BACKUP_TABLES) {
    const incoming = archive.tables[table];
    if (!incoming || incoming.length === 0) {
      report.tables.push({ table, written: 0, kept: 0, skipped: 0 });
      continue;
    }

    const existing = await store.readAll(table);
    const plan = planRestore(table, existing, incoming);
    if (plan.writes.length > 0) {
      await store.writeRows(table, plan.writes);
    }

    report.written += plan.writes.length;
    report.kept += plan.kept;
    report.skipped += plan.skipped;
    report.tables.push({
      table,
      written: plan.writes.length,
      kept: plan.kept,
      skipped: plan.skipped,
    });
  }

  report.issues.push(
    'Media files (OPFS audio/video) are not part of a backup. Import those files again as local tracks.'
  );
  return report;
}
