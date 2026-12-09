import { describe, expect, it } from 'vitest';
import { historyIdsToDelete } from '@/modules/music/playback/historyMaintenance';

const rows = (...trackIds: string[]) =>
  trackIds.map((trackId, i) => ({ id: `hist_${i}`, trackId }));

describe('history retention', () => {
  it('keeps the newest rows and deletes the rest', () => {
    expect(historyIdsToDelete(rows('a', 'b', 'c', 'd', 'e'), 2)).toEqual([
      'hist_2',
      'hist_3',
      'hist_4',
    ]);
  });

  it('collapses legacy duplicate rows for the same track, newest wins', () => {
    // Rows are newest-first, so hist_0 is the play that must survive.
    expect(historyIdsToDelete(rows('a', 'a', 'a'), 200)).toEqual(['hist_1', 'hist_2']);
  });

  it('deletes nothing while under the limit', () => {
    expect(historyIdsToDelete(rows('a', 'b'), 200)).toEqual([]);
  });

  it('survives an empty table', () => {
    expect(historyIdsToDelete([], 200)).toEqual([]);
  });
});
