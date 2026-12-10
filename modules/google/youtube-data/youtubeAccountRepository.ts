import {
  clearInMemoryYouTubeToken,
  getInMemoryYouTubeAccessToken,
} from '@/modules/google/auth/googleConnectionController';
import { isCacheStale } from '@/modules/google/storage/googleCachePolicy';
import {
  googleLocalRepository,
  type GoogleAccountCachedDataset,
} from '@/modules/google/storage/googleLocalRepository';
import {
  youtubeReadOnlyApiClient,
  YouTubeDataApiError,
} from '@/modules/google/youtube-data/youtubeDataApiClient';
import {
  mapYouTubeChannel,
  mapYouTubePlaylist,
  mapYouTubePlaylistItem,
  mapYouTubeSubscription,
  parseIso8601DurationToLabel,
} from '@/modules/google/youtube-data/youtubeMappers';
import type { LocalYouTubePlaylistItemRecord } from '@/storage/db/mediaDb';

let activeAccountController: AbortController | null = null;
let activeAccountSub: string | null = null;

function ensureAccountSignal(accountSub: string): AbortSignal {
  if (activeAccountSub !== accountSub) {
    activeAccountController?.abort();
    activeAccountController = new AbortController();
    activeAccountSub = accountSub;
  } else if (!activeAccountController || activeAccountController.signal.aborted) {
    activeAccountController = new AbortController();
  }
  return activeAccountController.signal;
}

export function abortAllGoogleAccountRequests(): void {
  activeAccountController?.abort();
  activeAccountController = null;
  activeAccountSub = null;
}

function requireAccessToken(accountSub: string): string {
  const token = getInMemoryYouTubeAccessToken(accountSub);
  if (!token) {
    throw new YouTubeDataApiError(
      'token-expired',
      'In-memory YouTube authorization token is missing or expired. Reconnect to refresh live data.'
    );
  }
  return token;
}

function handleApiFailure(accountSub: string, err: unknown): never {
  if (err instanceof YouTubeDataApiError && (err.code === 'unauthorized' || err.code === 'token-expired')) {
    clearInMemoryYouTubeToken();
  }
  throw err;
}

export const youtubeAccountRepository = {
  async loadCachedDataset(accountSub: string): Promise<GoogleAccountCachedDataset> {
    return googleLocalRepository.getAccountDataset(accountSub);
  },

  async syncInitialAccountData(
    accountSub: string,
    opts?: { forceRefresh?: boolean }
  ): Promise<GoogleAccountCachedDataset> {
    const signal = ensureAccountSignal(accountSub);
    const accessToken = requireAccessToken(accountSub);
    const existing = await googleLocalRepository.getAccountDataset(accountSub);

    const channelMeta = existing.meta[`${accountSub}:channel:all`];
    const subsMeta = existing.meta[`${accountSub}:subscriptions:all`];
    const playlistsMeta = existing.meta[`${accountSub}:playlists:all`];

    const needChannel = opts?.forceRefresh || !existing.channel || isCacheStale(channelMeta?.expiresAt);
    const needSubs =
      opts?.forceRefresh || existing.subscriptions.length === 0 || isCacheStale(subsMeta?.expiresAt);
    const needPlaylists =
      opts?.forceRefresh || existing.playlists.length === 0 || isCacheStale(playlistsMeta?.expiresAt);

    try {
      if (needChannel) {
        const channelApi = await youtubeReadOnlyApiClient.getMyChannel({
          accessToken,
          accountSub,
          signal,
        });
        const now = Date.now();
        const mapped = channelApi ? mapYouTubeChannel(channelApi, accountSub, now) : null;
        await googleLocalRepository.saveChannel(accountSub, mapped, now);
      }

      if (needSubs) {
        const page = await youtubeReadOnlyApiClient.listMySubscriptions(
          { accessToken, accountSub, signal },
          { maxResults: 25 }
        );
        const now = Date.now();
        const mappedSubs = page.items
          .map((item, idx) => mapYouTubeSubscription(item, accountSub, idx, now))
          .filter((x): x is NonNullable<typeof x> => x !== null);
        await googleLocalRepository.saveSubscriptionsPage(accountSub, mappedSubs, {
          replaceExisting: true,
          nextPageToken: page.nextPageToken,
          fetchedAt: now,
        });
      }

      if (needPlaylists) {
        const page = await youtubeReadOnlyApiClient.listMyPlaylists(
          { accessToken, accountSub, signal },
          { maxResults: 25 }
        );
        const now = Date.now();
        const mappedPlaylists = page.items.map((item, idx) =>
          mapYouTubePlaylist(item, accountSub, idx, now)
        );
        await googleLocalRepository.savePlaylistsPage(accountSub, mappedPlaylists, {
          replaceExisting: true,
          nextPageToken: page.nextPageToken,
          fetchedAt: now,
        });
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw err;
      }
      if (err instanceof YouTubeDataApiError) {
        await googleLocalRepository.recordErrorCode(accountSub, 'channel', err.code).catch(() => undefined);
      }
      handleApiFailure(accountSub, err);
    }

    return googleLocalRepository.getAccountDataset(accountSub);
  },

  async loadMoreSubscriptions(accountSub: string): Promise<GoogleAccountCachedDataset> {
    const signal = ensureAccountSignal(accountSub);
    const accessToken = requireAccessToken(accountSub);
    const existing = await googleLocalRepository.getAccountDataset(accountSub);
    const meta = existing.meta[`${accountSub}:subscriptions:all`];
    if (!meta?.pageToken) return existing;

    try {
      const page = await youtubeReadOnlyApiClient.listMySubscriptions(
        { accessToken, accountSub, signal },
        { pageToken: meta.pageToken, maxResults: 25 }
      );
      const now = Date.now();
      const baseIndex = existing.subscriptions.length;
      const mapped = page.items
        .map((item, idx) => mapYouTubeSubscription(item, accountSub, baseIndex + idx, now))
        .filter((x): x is NonNullable<typeof x> => x !== null);

      await googleLocalRepository.saveSubscriptionsPage(accountSub, mapped, {
        replaceExisting: false,
        nextPageToken: page.nextPageToken,
        fetchedAt: now,
      });
    } catch (err) {
      handleApiFailure(accountSub, err);
    }

    return googleLocalRepository.getAccountDataset(accountSub);
  },

  async loadMorePlaylists(accountSub: string): Promise<GoogleAccountCachedDataset> {
    const signal = ensureAccountSignal(accountSub);
    const accessToken = requireAccessToken(accountSub);
    const existing = await googleLocalRepository.getAccountDataset(accountSub);
    const meta = existing.meta[`${accountSub}:playlists:all`];
    if (!meta?.pageToken) return existing;

    try {
      const page = await youtubeReadOnlyApiClient.listMyPlaylists(
        { accessToken, accountSub, signal },
        { pageToken: meta.pageToken, maxResults: 25 }
      );
      const now = Date.now();
      const baseIndex = existing.playlists.length;
      const mapped = page.items.map((item, idx) =>
        mapYouTubePlaylist(item, accountSub, baseIndex + idx, now)
      );

      await googleLocalRepository.savePlaylistsPage(accountSub, mapped, {
        replaceExisting: false,
        nextPageToken: page.nextPageToken,
        fetchedAt: now,
      });
    } catch (err) {
      handleApiFailure(accountSub, err);
    }

    return googleLocalRepository.getAccountDataset(accountSub);
  },

  async loadPlaylistItems(
    accountSub: string,
    playlistId: string,
    opts?: { forceRefresh?: boolean; loadMore?: boolean }
  ): Promise<{
    items: LocalYouTubePlaylistItemRecord[];
    nextPageToken?: string;
    fetchedAt?: number;
  }> {
    const cached = await googleLocalRepository.getPlaylistItems(accountSub, playlistId);

    const isFresh =
      cached.items.length > 0 &&
      cached.meta &&
      !isCacheStale(cached.meta.expiresAt) &&
      !opts?.forceRefresh &&
      !opts?.loadMore;

    if (isFresh) {
      return {
        items: cached.items,
        nextPageToken: cached.meta?.pageToken,
        fetchedAt: cached.meta?.fetchedAt,
      };
    }

    const token = getInMemoryYouTubeAccessToken(accountSub);
    if (!token || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      if (cached.items.length > 0 && !opts?.forceRefresh && !opts?.loadMore) {
        return {
          items: cached.items,
          nextPageToken: cached.meta?.pageToken,
          fetchedAt: cached.meta?.fetchedAt,
        };
      }
      requireAccessToken(accountSub);
    }

    const signal = ensureAccountSignal(accountSub);
    const pageToken = opts?.loadMore ? cached.meta?.pageToken : undefined;
    if (opts?.loadMore && !pageToken) {
      return {
        items: cached.items,
        nextPageToken: undefined,
        fetchedAt: cached.meta?.fetchedAt,
      };
    }

    try {
      const page = await youtubeReadOnlyApiClient.listPlaylistItems(
        { accessToken: token!, accountSub, signal },
        { playlistId, pageToken, maxResults: 25 }
      );

      const videoIds = page.items
        .map((it) => it.contentDetails?.videoId || it.snippet?.resourceId?.videoId)
        .filter((id): id is string => Boolean(id));

      const durationByVideoId = new Map<string, string>();
      if (videoIds.length > 0) {
        const videoDetails = await youtubeReadOnlyApiClient
          .getVideosByIds({ accessToken: token!, accountSub, signal }, videoIds)
          .catch(() => []);
        for (const v of videoDetails) {
          const label = parseIso8601DurationToLabel(v.contentDetails?.duration);
          if (label) durationByVideoId.set(v.id, label);
        }
      }

      const now = Date.now();
      const basePos = opts?.loadMore ? cached.items.length : 0;
      const mapped = page.items.map((item, idx) =>
        mapYouTubePlaylistItem(
          item,
          accountSub,
          playlistId,
          basePos + idx,
          now,
          durationByVideoId
        )
      );

      await googleLocalRepository.savePlaylistItemsPage(accountSub, playlistId, mapped, {
        replaceExisting: !opts?.loadMore,
        nextPageToken: page.nextPageToken,
        fetchedAt: now,
      });

      const updated = await googleLocalRepository.getPlaylistItems(accountSub, playlistId);
      return {
        items: updated.items,
        nextPageToken: updated.meta?.pageToken,
        fetchedAt: updated.meta?.fetchedAt,
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw err;
      }
      if (cached.items.length > 0 && !opts?.forceRefresh) {
        return {
          items: cached.items,
          nextPageToken: cached.meta?.pageToken,
          fetchedAt: cached.meta?.fetchedAt,
        };
      }
      handleApiFailure(accountSub, err);
    }
  },
};
