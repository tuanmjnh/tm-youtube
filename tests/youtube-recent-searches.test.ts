import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const store = new Map<string, string>();

function installWindow() {
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage };
}

describe('recent YouTube searches (localStorage)', () => {
  beforeEach(() => {
    store.clear();
    installWindow();
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).window;
  });

  it('saves newest first, dedupes case-insensitively and keeps order stable', async () => {
    const { addYouTubeSearchQuery, getRecentYouTubeSearches } = await import(
      '@/modules/youtube/services/youtubeLibraryService'
    );
    addYouTubeSearchQuery('lofi');
    addYouTubeSearchQuery('costa rica');
    addYouTubeSearchQuery('LOFI');

    expect(getRecentYouTubeSearches()).toEqual(['LOFI', 'costa rica']);
  });

  it('ignores too-short queries and survives corrupt storage', async () => {
    const { addYouTubeSearchQuery, getRecentYouTubeSearches } = await import(
      '@/modules/youtube/services/youtubeLibraryService'
    );
    addYouTubeSearchQuery('  a  ');
    expect(getRecentYouTubeSearches()).toEqual([]);

    store.set('tm_youtube_recent_searches', '{"not":"an array"}');
    expect(getRecentYouTubeSearches()).toEqual([]);
    store.set('tm_youtube_recent_searches', 'not json');
    expect(getRecentYouTubeSearches()).toEqual([]);
  });

  it('caps the stored list and clears everything', async () => {
    const { addYouTubeSearchQuery, clearYouTubeSearchHistory, getRecentYouTubeSearches } =
      await import('@/modules/youtube/services/youtubeLibraryService');
    for (let i = 0; i < 40; i += 1) addYouTubeSearchQuery(`query ${i}`);

    expect(getRecentYouTubeSearches(8)).toHaveLength(8);
    expect(getRecentYouTubeSearches(8)[0]).toBe('query 39');

    clearYouTubeSearchHistory();
    expect(getRecentYouTubeSearches()).toEqual([]);
  });
});

describe('local YouTube watch history (localStorage)', () => {
  beforeEach(() => {
    store.clear();
    installWindow();
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).window;
  });

  it('keeps most recently watched first without duplicates', async () => {
    const { recordYouTubeWatch, getYouTubeWatchHistory } = await import(
      '@/modules/youtube/services/youtubeLibraryService'
    );
    recordYouTubeWatch('aaaaaaaaaaa');
    recordYouTubeWatch('bbbbbbbbbbb');
    recordYouTubeWatch('aaaaaaaaaaa');

    expect(getYouTubeWatchHistory()).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  });

  it('never tracks Made for Kids videos or videos with unknown metadata', async () => {
    const { shouldRecordYouTubeWatch } = await import(
      '@/modules/youtube/services/youtubeLibraryService'
    );

    expect(shouldRecordYouTubeWatch(undefined)).toBe(false);
    expect(shouldRecordYouTubeWatch({ madeForKids: true })).toBe(false);
    expect(shouldRecordYouTubeWatch({})).toBe(true);
  });

  it('ignores ids that are not valid YouTube video IDs', async () => {
    const { recordYouTubeWatch, getYouTubeWatchHistory } = await import(
      '@/modules/youtube/services/youtubeLibraryService'
    );
    recordYouTubeWatch('../etc/passwd');
    recordYouTubeWatch('');

    expect(getYouTubeWatchHistory()).toEqual([]);
  });

  it('caps the stored list and clears everything', async () => {
    const { recordYouTubeWatch, getYouTubeWatchHistory, clearYouTubeWatchHistory } = await import(
      '@/modules/youtube/services/youtubeLibraryService'
    );
    for (let i = 0; i < 40; i += 1) recordYouTubeWatch(`video${i}Id`);

    expect(getYouTubeWatchHistory(6)).toHaveLength(6);
    expect(getYouTubeWatchHistory(6)[0]).toBe('video39Id');

    clearYouTubeWatchHistory();
    expect(getYouTubeWatchHistory()).toEqual([]);
  });
});
