import { describe, expect, it } from 'vitest';
import {
  BACKUP_EXCLUDED_TABLES,
  BACKUP_SCHEMA_VERSION,
  BACKUP_TABLES,
  BackupError,
  backupFileName,
  createBackup,
  parseBackup,
  planRestore,
  restoreBackup,
  serializeBackup,
  type BackupTableName,
  type BackupTableStore,
} from '@/modules/backup/backupArchive';

type Rows = Partial<Record<BackupTableName, Record<string, unknown>[]>>;

function memoryStore(initial: Rows = {}): BackupTableStore & { data: Rows } {
  const data: Rows = {};
  for (const table of BACKUP_TABLES) data[table] = [...(initial[table] ?? [])];
  return {
    data,
    async readAll(table) {
      return [...(data[table] ?? [])];
    },
    async writeRows(table, rows) {
      const stored = new Map((data[table] ?? []).map((row) => [String(row.id ?? row.key), row]));
      for (const row of rows) stored.set(String(row.id ?? row.key), row);
      data[table] = [...stored.values()];
    },
  };
}

describe('createBackup', () => {
  it('exports user tables and never the credential or account tables', async () => {
    const store = memoryStore({
      tracks: [{ id: 'trk_1', title: 'Song', sourceType: 'opfs-file', createdAt: 1 }],
      history: [{ id: 'h1', trackId: 'trk_1', title: 'Song', playedAt: 5 }],
    });

    const { archive } = await createBackup(store, new Date('2026-12-12T10:00:00Z'));

    expect(archive.manifest.appId).toBe('tm-youtube');
    expect(archive.manifest.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(archive.manifest.includesMediaFiles).toBe(false);
    expect(archive.manifest.rowCounts.tracks).toBe(1);
    expect(Object.keys(archive.tables).sort()).toEqual([...BACKUP_TABLES].sort());
    for (const excluded of BACKUP_EXCLUDED_TABLES) {
      expect(archive.tables).not.toHaveProperty(excluded);
    }
  });

  it('drops rows without a usable key', async () => {
    const store = memoryStore({
      tracks: [{ id: 'trk_1', title: 'ok' }, { title: 'no id' }, { id: 42 }],
    });
    const { archive, issues } = await createBackup(store);
    expect(archive.tables.tracks).toHaveLength(1);
    expect(issues.join(' ')).toContain('dropped 2');
  });
});

describe('parseBackup', () => {
  it('round-trips an exported archive', async () => {
    const store = memoryStore({ playlists: [{ id: 'pl_1', name: 'Mix', createdAt: 1, updatedAt: 2 }] });
    const { archive } = await createBackup(store);
    const parsed = parseBackup(serializeBackup(archive));
    expect(parsed.archive.tables.playlists).toEqual(archive.tables.playlists);
    expect(parsed.issues).toEqual([]);
  });

  it('rejects a file from another app', () => {
    expect(() => parseBackup('{"manifest":{"appId":"other","schemaVersion":1},"tables":{}}')).toThrow(
      BackupError
    );
  });

  it('rejects a newer schema version', () => {
    const text = JSON.stringify({
      manifest: { appId: 'tm-youtube', schemaVersion: BACKUP_SCHEMA_VERSION + 1 },
      tables: {},
    });
    try {
      parseBackup(text);
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BackupError).code).toBe('UNSUPPORTED_VERSION');
    }
  });

  it('rejects invalid JSON and empty files', () => {
    expect(() => parseBackup('')).toThrow(BackupError);
    expect(() => parseBackup('not json')).toThrow(BackupError);
  });

  it('ignores unknown tables and reports them', () => {
    const text = JSON.stringify({
      manifest: { appId: 'tm-youtube', schemaVersion: 1, exportedAt: '2026-12-12T00:00:00.000Z' },
      tables: { tracks: [], somethingElse: [{ id: 'x' }] },
    });
    const parsed = parseBackup(text);
    expect(parsed.archive.tables.tracks).toEqual([]);
    expect(parsed.issues.join(' ')).toContain('somethingElse: ignored');
  });
});

describe('planRestore', () => {
  it('keeps a newer stored row and writes a newer incoming row', () => {
    const existing = [
      { id: 'a', title: 'stored newer', updatedAt: 20 },
      { id: 'b', title: 'stored older', updatedAt: 5 },
    ];
    const incoming = [
      { id: 'a', title: 'incoming older', updatedAt: 10 },
      { id: 'b', title: 'incoming newer', updatedAt: 30 },
      { id: 'c', title: 'new row', updatedAt: 1 },
    ];

    const plan = planRestore('tracks', existing, incoming);
    expect(plan.writes.map((row) => row.id).sort()).toEqual(['b', 'c']);
    expect(plan.kept).toBe(1);
    expect(plan.skipped).toBe(0);
  });

  it('uses the appSettings key field and skips keyless rows', () => {
    const plan = planRestore('appSettings', [{ key: 'theme', value: 'dark' }], [
      { key: 'theme', value: 'light' },
      { value: 'orphan' },
    ]);
    expect(plan.writes).toEqual([]);
    expect(plan.kept).toBe(1);
    expect(plan.skipped).toBe(1);
  });
});

describe('restoreBackup', () => {
  it('writes rows into an empty install and is idempotent', async () => {
    const source = memoryStore({
      tracks: [{ id: 'trk_1', title: 'Song', createdAt: 1 }],
      playlists: [{ id: 'pl_1', name: 'Mix', createdAt: 1, updatedAt: 1 }],
    });
    const { archive } = await createBackup(source);
    const text = serializeBackup(archive);

    const target = memoryStore();
    const first = await restoreBackup(parseBackup(text).archive, target);
    expect(first.written).toBe(2);
    expect(target.data.tracks).toHaveLength(1);
    expect(first.issues.join(' ')).toContain('not part of a backup');

    const second = await restoreBackup(parseBackup(text).archive, target);
    expect(second.written).toBe(0);
    expect(second.kept).toBe(2);
    expect(target.data.tracks).toHaveLength(1);
  });
});

describe('backupFileName', () => {
  it('uses a sortable timestamp and a json extension', () => {
    expect(backupFileName(new Date('2026-12-12T10:11:12Z'))).toBe(
      'tm-youtube-backup-2026-12-12-10-11-12.json'
    );
  });
});
