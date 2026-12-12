import { db } from '@/storage/db/mediaDb';
import type { BackupTableName, BackupTableStore } from './backupArchive';

/**
 * Dexie-backed table store for backup export and import.
 * Only the tables listed in `BACKUP_TABLES` are reachable through this store,
 * so a backup can never read the credential vault.
 */
export const mediaDbBackupStore: BackupTableStore = {
  async readAll(table: BackupTableName): Promise<unknown[]> {
    return db.table(table).toArray();
  },

  async writeRows(table: BackupTableName, rows: Record<string, unknown>[]): Promise<void> {
    if (rows.length === 0) return;
    // One transaction per table: a failed table does not roll back the others,
    // and a re-run of the import is safe because every write is an upsert.
    await db.transaction('rw', db.table(table), async () => {
      await db.table(table).bulkPut(rows);
    });
  },
};
