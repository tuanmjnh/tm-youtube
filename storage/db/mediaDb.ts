import Dexie, { type Table } from 'dexie';

export type TrackSourceType =
  | 'local-file'
  | 'opfs-file'
  | 'direct-audio'
  | 'podcast'
  | 'hls-audio';

export type TrackRights = 'user-owned' | 'licensed' | 'publisher-provided' | 'unknown';

export interface TrackRecord {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  durationSeconds?: number;
  mimeType?: string;
  sourceType: TrackSourceType;
  sourceProviderId: string;
  url?: string;
  opfsKey?: string;
  fileSizeBytes?: number;
  rights: TrackRights;
  createdAt: number;
  lastPlayedAt?: number;
}

export interface PlaylistRecord {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistItemRecord {
  id: string;
  playlistId: string;
  trackId: string;
  position: number;
  addedAt: number;
}

export type DownloadJobStatus =
  | 'queued'
  | 'inspecting'
  | 'ready'
  | 'downloading'
  | 'paused'
  | 'merging'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'deleted';

export interface DownloadJobRecord {
  id: string;
  sourceUrl: string;
  providerId: string;
  /**
   * yt-dlp only: 'client' downloads in the browser, 'server' streams from /api/downloader/fetch.
   * 'native' marks an Android shell download that writes into the device Downloads folder.
   */
  engine?: 'client' | 'server' | 'native';
  sourceTitle: string;
  formatId: string;
  formatLabel?: string;
  outputName: string;
  outputMimeType?: string;
  /** Carried onto the library track so YouTube audio keeps its artwork and length. */
  thumbnailUrl?: string;
  durationSeconds?: number;
  creator?: string;
  /** Set from the source format: an audio-only webm/mkv still becomes a library track. */
  audioOnly?: boolean;
  status: DownloadJobStatus;
  bytesDownloaded: number;
  totalBytes?: number;
  progressRatio?: number;
  createdAt: number;
  updatedAt: number;
  exportedToDevice?: boolean;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  opfsKey?: string;
  resumeData?: {
    etag?: string;
    lastModified?: string;
    acceptsRanges?: boolean;
    nextByteOffset?: number;
    segmentIndex?: number;
    segmentUrls?: string[];
    manifestFingerprint?: string;
  };
}

export interface ProviderConfigRecord {
  id: string;
  displayName: string;
  enabled: boolean;
  policyStatus: 'allowed' | 'restricted' | 'blocked' | 'needs-review';
  updatedAt: number;
}

export interface PlaybackStateRecord {
  id: string;
  currentTrackId?: string;
  positionSeconds: number;
  volume: number;
  muted: boolean;
  repeat: 'off' | 'one' | 'all';
  shuffle: boolean;
  queueTrackIds: string[];
  originalQueueTrackIds: string[];
  queueIndex: number;
  updatedAt: number;
}

export interface HistoryRecord {
  id: string;
  trackId: string;
  title: string;
  artist?: string;
  playedAt: number;
  positionSeconds: number;
}

export interface FavoriteRecord {
  id: string;
  itemType: 'track' | 'podcast' | 'youtube-bookmark';
  itemId: string;
  createdAt: number;
}

export interface YouTubeBookmarkRecord {
  id: string;
  videoId: string;
  title: string;
  channelTitle: string;
  channelId?: string;
  thumbnailUrl?: string;
  durationLabel?: string;
  /** YouTube API data may only be cached for a limited period. */
  metadataFetchedAt?: number;
  addedAt: number;
}

export interface PodcastFeedRecord {
  id: string;
  feedUrl: string;
  title: string;
  author?: string;
  description?: string;
  artworkUrl?: string;
  episodeCount: number;
  updatedAt: number;
}

export interface AppSettingRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

export interface RuntimeStateRecord {
  id: string;
  runtimeId: string;
  activeVersion: string;
  activeManifestVersion: number;
  activeNamespace: string;
  lastKnownCacheState: string;
  autoPrepare: boolean;
  lastCheckedAt?: number;
  lastPreparedAt?: number;
  lastError?: string | null;
  updatedAt: number;
}

export interface RuntimeAssetMetadataRecord {
  id: string;
  namespace: string;
  assetId: string;
  url: string;
  status: 'pending' | 'verified' | 'invalid' | 'missing';
  bytes: number;
  sha256?: string;
  contentType?: string;
  etag?: string;
  verifiedAt?: number;
  error?: string;
  updatedAt: number;
}

export type GoogleYouTubeAuthHistoryState =
  | 'not-authorized'
  | 'authorized-before'
  | 'revoked'
  | 'unknown';

export interface LocalGoogleAccountRecord {
  id: string; // Google OIDC sub (or stable provider uid)
  firebaseUid?: string;
  email?: string;
  name?: string;
  pictureUrl?: string;
  connectedAt: number;
  lastIdentitySeenAt: number;
  youtubeAuthorizationState: GoogleYouTubeAuthHistoryState;
}

export interface LocalYouTubeChannelRecord {
  id: string; // `${googleAccountSub}:${channelId}`
  channelId: string;
  googleAccountSub: string;
  title?: string;
  description?: string;
  customUrl?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
  subscriberCount?: string;
  videoCount?: string;
  viewCount?: string;
  uploadsPlaylistId?: string;
  fetchedAt: number;
}

export interface LocalYouTubeSubscriptionRecord {
  id: string; // `${googleAccountSub}:${subscriptionId}`
  subscriptionId: string;
  googleAccountSub: string;
  channelId: string;
  channelTitle?: string;
  channelDescription?: string;
  thumbnailUrl?: string;
  subscribedAt?: string;
  totalItemCount?: number;
  newItemCount?: number;
  orderIndex: number;
  fetchedAt: number;
}

export interface LocalYouTubePlaylistRecord {
  id: string; // `${googleAccountSub}:${playlistId}`
  playlistId: string;
  googleAccountSub: string;
  title: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  itemCount?: number;
  privacyStatus?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
  orderIndex: number;
  fetchedAt: number;
}

export interface LocalYouTubePlaylistItemRecord {
  id: string; // `${googleAccountSub}:${playlistItemId}`
  playlistItemId: string;
  googleAccountSub: string;
  playlistId: string;
  videoId?: string;
  position: number;
  title?: string;
  channelTitle?: string;
  channelId?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
  durationLabel?: string;
  fetchedAt: number;
}

export type GoogleCacheResourceType =
  | 'channel'
  | 'subscriptions'
  | 'playlists'
  | 'playlist-items'
  | 'video-details';

export interface GoogleDataCacheMetadataRecord {
  id: string; // `${googleAccountSub}:${resourceType}:${resourceId ?? 'all'}`
  googleAccountSub: string;
  resourceType: GoogleCacheResourceType;
  resourceId?: string;
  fetchedAt: number;
  expiresAt: number;
  pageToken?: string;
  isComplete: boolean;
  lastErrorCode?: string;
}

/** Encrypted, opt-in YouTube cookie jar. Never contains plaintext cookie text. */
export interface LocalCookieVaultRecord {
  id: string;
  format: 'netscape';
  encryption: 'AES-GCM';
  ciphertext: ArrayBuffer;
  iv: Uint8Array;
  protectionMode: 'device-key';
  createdAt: number;
  updatedAt: number;
  importedRowCount: number;
  relevantDomainCount: number;
  expiredRowCount: number;
  vaultRevision: number;
}

/** Non-extractable AES-GCM key; structured-cloned into IndexedDB by the browser. */
export interface LocalCookieVaultKeyRecord {
  id: string;
  key: CryptoKey;
}

class MediaDatabase extends Dexie {
  tracks!: Table<TrackRecord, string>;
  playlists!: Table<PlaylistRecord, string>;
  playlistItems!: Table<PlaylistItemRecord, string>;
  downloadJobs!: Table<DownloadJobRecord, string>;
  providerConfigs!: Table<ProviderConfigRecord, string>;
  playbackState!: Table<PlaybackStateRecord, string>;
  history!: Table<HistoryRecord, string>;
  favorites!: Table<FavoriteRecord, string>;
  youtubeBookmarks!: Table<YouTubeBookmarkRecord, string>;
  podcastFeeds!: Table<PodcastFeedRecord, string>;
  appSettings!: Table<AppSettingRecord, string>;
  runtimeStates!: Table<RuntimeStateRecord, string>;
  runtimeAssets!: Table<RuntimeAssetMetadataRecord, string>;
  googleAccounts!: Table<LocalGoogleAccountRecord, string>;
  googleYouTubeChannels!: Table<LocalYouTubeChannelRecord, string>;
  googleYouTubeSubscriptions!: Table<LocalYouTubeSubscriptionRecord, string>;
  googleYouTubePlaylists!: Table<LocalYouTubePlaylistRecord, string>;
  googleYouTubePlaylistItems!: Table<LocalYouTubePlaylistItemRecord, string>;
  googleDataCacheMeta!: Table<GoogleDataCacheMetadataRecord, string>;
  localCookieVault!: Table<LocalCookieVaultRecord, string>;
  localCookieVaultKeys!: Table<LocalCookieVaultKeyRecord, string>;

  constructor() {
    super('tm_youtube_media_db');

    this.version(1).stores({
      tracks: 'id, sourceType, createdAt, lastPlayedAt, title',
      playlists: 'id, updatedAt, name',
      playlistItems: 'id, [playlistId+position], playlistId, trackId',
      downloadJobs: 'id, status, createdAt, updatedAt, providerId',
      providerConfigs: 'id, enabled, updatedAt',
      playbackState: 'id',
      history: 'id, playedAt, trackId',
      favorites: 'id, itemType, itemId, createdAt',
      youtubeBookmarks: 'id, videoId, addedAt',
      podcastFeeds: 'id, feedUrl, updatedAt',
      appSettings: 'key, updatedAt',
    });

    this.version(2).stores({
      youtubeSearchHistory: 'id, query, searchedAt',
    });

    // Recent searches moved to localStorage (tiny preference, not media data).
    this.version(3).stores({
      youtubeSearchHistory: null,
    });

    this.version(4).stores({
      runtimeStates: 'id, runtimeId, activeVersion, updatedAt',
      runtimeAssets: 'id, [namespace+assetId], namespace, status, updatedAt',
    });

    this.version(5).stores({
      googleAccounts: 'id, lastIdentitySeenAt',
      googleYouTubeChannels: 'id, googleAccountSub, channelId, fetchedAt',
      googleYouTubeSubscriptions:
        'id, [googleAccountSub+channelId], googleAccountSub, channelId, fetchedAt',
      googleYouTubePlaylists: 'id, googleAccountSub, playlistId, fetchedAt',
      googleYouTubePlaylistItems:
        'id, [googleAccountSub+playlistId], [googleAccountSub+playlistId+position], googleAccountSub, playlistId, videoId, fetchedAt',
      googleDataCacheMeta: 'id, googleAccountSub, [googleAccountSub+resourceType], expiresAt',
    });

    // Encrypted cookie vault lives in its own tables so it can be deleted independently.
    this.version(6).stores({
      localCookieVault: 'id, updatedAt',
      localCookieVaultKeys: 'id',
    });
  }
}

export const db = new MediaDatabase();

export async function ensureDefaultSeedData(): Promise<void> {
  if (typeof window === 'undefined') return;

  const existingProviders = await db.providerConfigs.count();
  if (existingProviders === 0) {
    const now = Date.now();
    await db.providerConfigs.bulkPut([
      {
        id: 'direct-http',
        displayName: 'Direct HTTP(S) Media',
        enabled: true,
        policyStatus: 'allowed',
        updatedAt: now,
      },
      {
        id: 'rss-podcast',
        displayName: 'Podcast / RSS Enclosure',
        enabled: true,
        policyStatus: 'allowed',
        updatedAt: now,
      },
      {
        id: 'hls',
        displayName: 'Public Non-DRM HLS (VOD)',
        enabled: true,
        policyStatus: 'allowed',
        updatedAt: now,
      },
      {
        id: 'dash',
        displayName: 'Public Non-DRM DASH',
        enabled: false,
        policyStatus: 'needs-review',
        updatedAt: now,
      },
      {
        id: 'yt-dlp',
        displayName: 'yt-dlp Extractor (supported sites)',
        enabled: true,
        policyStatus: 'allowed',
        updatedAt: now,
      },
    ]);
  }

  // One-time migration: the old blocked "youtube"/"yt-dlp-wasm" seed rows.
  const hasNewRow = await db.providerConfigs.get('yt-dlp');
  if (!hasNewRow) {
    const legacy = await db.providerConfigs.get('youtube');
    if (legacy) {
      await db.providerConfigs.bulkDelete(['youtube', 'yt-dlp-wasm']).catch(() => undefined);
      await db.providerConfigs.put({
        id: 'yt-dlp',
        displayName: 'yt-dlp Extractor (supported sites)',
        enabled: true,
        policyStatus: 'allowed',
        updatedAt: Date.now(),
      });
    }
  }
}

export async function toggleProviderEnabled(id: string, enabled: boolean): Promise<void> {
  await db.providerConfigs.update(id, { enabled, updatedAt: Date.now() });
}

export async function addTrackToPlaylist(playlistId: string, trackId: string): Promise<void> {
  const count = await db.playlistItems.where('playlistId').equals(playlistId).count();
  const now = Date.now();
  await db.playlistItems.put({
    id: `pli_${playlistId}_${trackId}_${now}`,
    playlistId,
    trackId,
    position: count,
    addedAt: now,
  });
}

export async function savePodcastEpisodeTrack(input: {
  id: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  mimeType?: string;
  enclosureUrl: string;
  lengthBytes?: number;
}): Promise<TrackRecord> {
  const track: TrackRecord = {
    id: `pod_ep_${input.id}`,
    title: input.title,
    artist: input.artist,
    artworkUrl: input.artworkUrl,
    mimeType: input.mimeType || 'audio/mpeg',
    sourceType: 'podcast',
    sourceProviderId: 'rss-podcast',
    url: input.enclosureUrl,
    fileSizeBytes: input.lengthBytes,
    rights: 'publisher-provided',
    createdAt: Date.now(),
  };
  await db.tracks.put(track);
  return track;
}


