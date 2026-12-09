import { db } from '@/storage/db/mediaDb';

/** Newest-first history rows kept; older plays are deleted after each insert. */
export const HISTORY_LIMIT = 200;

/**
 * Ids to delete from rows sorted newest-first: repeated plays of one track keep only the
 * newest row, and everything past `limit` goes.
 */
export function historyIdsToDelete(
  rows: Array<{ id: string; trackId: string }>,
  limit = HISTORY_LIMIT
): string[] {
  const seen = new Set<string>();
  const stale: string[] = [];

  rows.forEach((row, index) => {
    if (index >= Math.max(limit, 0) || seen.has(row.trackId)) {
      stale.push(row.id);
    } else {
      seen.add(row.trackId);
    }
  });

  return stale;
}

export async function pruneHistory(limit = HISTORY_LIMIT): Promise<void> {
  const stale = historyIdsToDelete(
    await db.history.orderBy('playedAt').reverse().toArray(),
    limit
  );
  if (stale.length > 0) await db.history.bulkDelete(stale);
}
