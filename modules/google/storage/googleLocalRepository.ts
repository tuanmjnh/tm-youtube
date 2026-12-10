import {
  db,
  type GoogleCacheResourceType,
  type GoogleDataCacheMetadataRecord,
  type GoogleYouTubeAuthHistoryState,
  type LocalGoogleAccountRecord,
  type LocalYouTubeChannelRecord,
  type LocalYouTubePlaylistItemRecord,
  type LocalYouTubePlaylistRecord,
  type LocalYouTubeSubscriptionRecord,
} from '@/storage/db/mediaDb';
import {
  GOOGLE_CACHE_TTL_MS,
  makeCacheMetaId,
} from '@/modules/google/storage/googleCachePolicy';

export interface GoogleAccountCachedDataset {
  account: LocalGoogleAccountRecord | null;
  channel: LocalYouTubeChannelRecord | null;
  subscriptions: LocalYouTubeSubscriptionRecord[];
  playlists: LocalYouTubePlaylistRecord[];
  meta: Record<string, GoogleDataCacheMetadataRecord>;
}

export interface LocalGoogleExportSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  snapshotNote: string;
  googleAccountSub: string;
  account: LocalGoogleAccountRecord | null;
  channels: LocalYouTubeChannelRecord[];
  subscriptions: LocalYouTubeSubscriptionRecord[];
  playlists: LocalYouTubePlaylistRecord[];
  playlistItems: LocalYouTubePlaylistItemRecord[];
}

export const googleLocalRepository = {
  async upsertAccountSnapshot(input: {
    sub: string;
    firebaseUid?: string;
    email?: string;
    name?: string;
    pictureUrl?: string;
    youtubeAuthorizationState?: GoogleYouTubeAuthHistoryState;
  }): Promise<LocalGoogleAccountRecord> {
    const now = Date.now();
    const existing = await db.googleAccounts.get(input.sub);
    const record: LocalGoogleAccountRecord = {
      id: input.sub,
      firebaseUid: input.firebaseUid ?? existing?.firebaseUid,
      email: input.email ?? existing?.email,
      name: input.name ?? existing?.name,
      pictureUrl: input.pictureUrl ?? existing?.pictureUrl,
      connectedAt: existing?.connectedAt ?? now,
      lastIdentitySeenAt: now,
      youtubeAuthorizationState:
        input.youtubeAuthorizationState ??
        existing?.youtubeAuthorizationState ??
        'not-authorized',
    };
    await db.googleAccounts.put(record);
    return record;
  },

  async setYouTubeAuthorizationState(
    sub: string,
    state: GoogleYouTubeAuthHistoryState
  ): Promise<void> {
    const existing = await db.googleAccounts.get(sub);
    if (!existing) return;
    await db.googleAccounts.update(sub, { youtubeAuthorizationState: state });
  },

  async getLatestAccount(): Promise<LocalGoogleAccountRecord | null> {
    const all = await db.googleAccounts.orderBy('lastIdentitySeenAt').reverse().limit(1).toArray();
    return all[0] ?? null;
  },

  async getAccountDataset(sub: string): Promise<GoogleAccountCachedDataset> {
    const [account, channels, subscriptions, playlists, metaList] = await Promise.all([
      db.googleAccounts.get(sub),
      db.googleYouTubeChannels.where('googleAccountSub').equals(sub).toArray(),
      db.googleYouTubeSubscriptions.where('googleAccountSub').equals(sub).toArray(),
      db.googleYouTubePlaylists.where('googleAccountSub').equals(sub).toArray(),
      db.googleDataCacheMeta.where('googleAccountSub').equals(sub).toArray(),
    ]);

    subscriptions.sort((a, b) => a.orderIndex - b.orderIndex);
    playlists.sort((a, b) => a.orderIndex - b.orderIndex);

    const meta: Record<string, GoogleDataCacheMetadataRecord> = {};
    for (const m of metaList) {
      meta[m.id] = m;
    }

    return {
      account: account ?? null,
      channel: channels[0] ?? null,
      subscriptions,
      playlists,
      meta,
    };
  },

  async getPlaylistItems(
    sub: string,
    playlistId: string
  ): Promise<{
    items: LocalYouTubePlaylistItemRecord[];
    meta: GoogleDataCacheMetadataRecord | null;
  }> {
    const [items, meta] = await Promise.all([
      db.googleYouTubePlaylistItems
        .where('[googleAccountSub+playlistId]')
        .equals([sub, playlistId])
        .toArray(),
      db.googleDataCacheMeta.get(makeCacheMetaId(sub, 'playlist-items', playlistId)),
    ]);
    items.sort((a, b) => a.position - b.position);
    return { items, meta: meta ?? null };
  },

  async saveChannel(
    sub: string,
    channel: LocalYouTubeChannelRecord | null,
    fetchedAt = Date.now()
  ): Promise<void> {
    await db.transaction(
      'rw',
      db.googleYouTubeChannels,
      db.googleDataCacheMeta,
      async () => {
        await db.googleYouTubeChannels.where('googleAccountSub').equals(sub).delete();
        if (channel) {
          await db.googleYouTubeChannels.put(channel);
        }
        await db.googleDataCacheMeta.put({
          id: makeCacheMetaId(sub, 'channel'),
          googleAccountSub: sub,
          resourceType: 'channel',
          fetchedAt,
          expiresAt: fetchedAt + GOOGLE_CACHE_TTL_MS.channel,
          isComplete: true,
        });
      }
    );
  },

  async saveSubscriptionsPage(
    sub: string,
    records: LocalYouTubeSubscriptionRecord[],
    opts: { replaceExisting: boolean; nextPageToken?: string; fetchedAt?: number }
  ): Promise<void> {
    const fetchedAt = opts.fetchedAt ?? Date.now();
    await db.transaction(
      'rw',
      db.googleYouTubeSubscriptions,
      db.googleDataCacheMeta,
      async () => {
        if (opts.replaceExisting) {
          await db.googleYouTubeSubscriptions.where('googleAccountSub').equals(sub).delete();
        }
        if (records.length > 0) {
          await db.googleYouTubeSubscriptions.bulkPut(records);
        }
        await db.googleDataCacheMeta.put({
          id: makeCacheMetaId(sub, 'subscriptions'),
          googleAccountSub: sub,
          resourceType: 'subscriptions',
          fetchedAt,
          expiresAt: fetchedAt + GOOGLE_CACHE_TTL_MS.subscriptions,
          pageToken: opts.nextPageToken,
          isComplete: !opts.nextPageToken,
        });
      }
    );
  },

  async savePlaylistsPage(
    sub: string,
    records: LocalYouTubePlaylistRecord[],
    opts: { replaceExisting: boolean; nextPageToken?: string; fetchedAt?: number }
  ): Promise<void> {
    const fetchedAt = opts.fetchedAt ?? Date.now();
    await db.transaction(
      'rw',
      db.googleYouTubePlaylists,
      db.googleDataCacheMeta,
      async () => {
        if (opts.replaceExisting) {
          await db.googleYouTubePlaylists.where('googleAccountSub').equals(sub).delete();
        }
        if (records.length > 0) {
          await db.googleYouTubePlaylists.bulkPut(records);
        }
        await db.googleDataCacheMeta.put({
          id: makeCacheMetaId(sub, 'playlists'),
          googleAccountSub: sub,
          resourceType: 'playlists',
          fetchedAt,
          expiresAt: fetchedAt + GOOGLE_CACHE_TTL_MS.playlists,
          pageToken: opts.nextPageToken,
          isComplete: !opts.nextPageToken,
        });
      }
    );
  },

  async savePlaylistItemsPage(
    sub: string,
    playlistId: string,
    records: LocalYouTubePlaylistItemRecord[],
    opts: { replaceExisting: boolean; nextPageToken?: string; fetchedAt?: number }
  ): Promise<void> {
    const fetchedAt = opts.fetchedAt ?? Date.now();
    await db.transaction(
      'rw',
      db.googleYouTubePlaylistItems,
      db.googleDataCacheMeta,
      async () => {
        if (opts.replaceExisting) {
          await db.googleYouTubePlaylistItems
            .where('[googleAccountSub+playlistId]')
            .equals([sub, playlistId])
            .delete();
        }
        if (records.length > 0) {
          await db.googleYouTubePlaylistItems.bulkPut(records);
        }
        await db.googleDataCacheMeta.put({
          id: makeCacheMetaId(sub, 'playlist-items', playlistId),
          googleAccountSub: sub,
          resourceType: 'playlist-items',
          resourceId: playlistId,
          fetchedAt,
          expiresAt: fetchedAt + GOOGLE_CACHE_TTL_MS['playlist-items'],
          pageToken: opts.nextPageToken,
          isComplete: !opts.nextPageToken,
        });
      }
    );
  },

  async recordErrorCode(
    sub: string,
    resourceType: GoogleCacheResourceType,
    errorCode: string,
    resourceId?: string
  ): Promise<void> {
    const id = makeCacheMetaId(sub, resourceType, resourceId);
    const existing = await db.googleDataCacheMeta.get(id);
    if (existing) {
      await db.googleDataCacheMeta.update(id, { lastErrorCode: errorCode });
    } else {
      await db.googleDataCacheMeta.put({
        id,
        googleAccountSub: sub,
        resourceType,
        resourceId,
        fetchedAt: 0,
        expiresAt: 0,
        isComplete: false,
        lastErrorCode: errorCode,
      });
    }
  },

  /**
   * Isolated deletion: ONLY deletes Google integration records for `sub`.
   * Never touches OPFS downloads, local tracks/playlists/history, WASM runtime cache, or app settings.
   */
  async clearAccountCache(sub: string, opts?: { keepAccountRecord?: boolean }): Promise<void> {
    await db.transaction(
      'rw',
      [
        db.googleAccounts,
        db.googleYouTubeChannels,
        db.googleYouTubeSubscriptions,
        db.googleYouTubePlaylists,
        db.googleYouTubePlaylistItems,
        db.googleDataCacheMeta,
      ],
      async () => {
        await Promise.all([
          db.googleYouTubeChannels.where('googleAccountSub').equals(sub).delete(),
          db.googleYouTubeSubscriptions.where('googleAccountSub').equals(sub).delete(),
          db.googleYouTubePlaylists.where('googleAccountSub').equals(sub).delete(),
          db.googleYouTubePlaylistItems.where('googleAccountSub').equals(sub).delete(),
          db.googleDataCacheMeta.where('googleAccountSub').equals(sub).delete(),
        ]);
        if (!opts?.keepAccountRecord) {
          await db.googleAccounts.delete(sub);
        }
      }
    );
  },

  async clearAllGoogleCaches(): Promise<void> {
    await db.transaction(
      'rw',
      [
        db.googleAccounts,
        db.googleYouTubeChannels,
        db.googleYouTubeSubscriptions,
        db.googleYouTubePlaylists,
        db.googleYouTubePlaylistItems,
        db.googleDataCacheMeta,
      ],
      async () => {
        await Promise.all([
          db.googleAccounts.clear(),
          db.googleYouTubeChannels.clear(),
          db.googleYouTubeSubscriptions.clear(),
          db.googleYouTubePlaylists.clear(),
          db.googleYouTubePlaylistItems.clear(),
          db.googleDataCacheMeta.clear(),
        ]);
      }
    );
  },

  async exportAccountSnapshot(sub: string): Promise<LocalGoogleExportSnapshot> {
    const [account, channels, subscriptions, playlists, playlistItems] = await Promise.all([
      db.googleAccounts.get(sub),
      db.googleYouTubeChannels.where('googleAccountSub').equals(sub).toArray(),
      db.googleYouTubeSubscriptions.where('googleAccountSub').equals(sub).toArray(),
      db.googleYouTubePlaylists.where('googleAccountSub').equals(sub).toArray(),
      db.googleYouTubePlaylistItems.where('googleAccountSub').equals(sub).toArray(),
    ]);

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      snapshotNote:
        'Local TM-Youtube cache snapshot stored on this device. Not a complete Google account export; excludes tokens and private YouTube watch history.',
      googleAccountSub: sub,
      account: account ?? null,
      channels,
      subscriptions,
      playlists,
      playlistItems,
    };
  },
};
