'use client';

import { create } from 'zustand';
import {
  authorizeYouTubeReadOnly,
  clearInMemoryYouTubeToken,
  disconnectGoogleSession,
  getInMemoryTokenExpiry,
  hasValidInMemoryYouTubeToken,
  mapApiErrorCodeToStatus,
  resolveRedirectAuthOnStartup,
  signInGoogleIdentity,
  subscribeFirebaseIdentity,
} from '@/modules/google/auth/googleConnectionController';
import type {
  GoogleConnectionError,
  GoogleConnectionStatus,
  GoogleIdentityProfile,
} from '@/modules/google/auth/googleConnection.types';
import {
  googleLocalRepository,
  type GoogleAccountCachedDataset,
  type LocalGoogleExportSnapshot,
} from '@/modules/google/storage/googleLocalRepository';
import {
  abortAllGoogleAccountRequests,
  youtubeAccountRepository,
} from '@/modules/google/youtube-data/youtubeAccountRepository';
import { YouTubeDataApiError } from '@/modules/google/youtube-data/youtubeDataApiClient';
import type { LocalYouTubePlaylistItemRecord } from '@/storage/db/mediaDb';

export type GoogleHomeTab = 'channel' | 'subscriptions' | 'playlists' | 'unavailable';

interface PlaylistItemsViewState {
  items: LocalYouTubePlaylistItemRecord[];
  nextPageToken?: string;
  fetchedAt?: number;
  loading: boolean;
  error?: string | null;
}

interface GoogleAccountState {
  initialized: boolean;
  status: GoogleConnectionStatus;
  profile: GoogleIdentityProfile | null;
  hasInMemoryToken: boolean;
  tokenExpiresAt: number | null;
  dataset: GoogleAccountCachedDataset | null;
  playlistItemsById: Record<string, PlaylistItemsViewState>;
  selectedPlaylistId: string | null;
  activeTab: GoogleHomeTab;
  error: GoogleConnectionError | null;
  isSyncing: boolean;

  init: () => () => void;
  setActiveTab: (tab: GoogleHomeTab) => void;
  setSelectedPlaylistId: (playlistId: string | null) => void;
  signInWithGoogle: () => Promise<void>;
  connectYouTubeReadOnly: () => Promise<void>;
  refreshAllData: (forceRefresh?: boolean) => Promise<void>;
  loadMoreSubscriptions: () => Promise<void>;
  loadMorePlaylists: () => Promise<void>;
  openPlaylist: (playlistId: string, opts?: { forceRefresh?: boolean; loadMore?: boolean }) => Promise<void>;
  disconnect: (opts?: { revokeRemotePermission?: boolean; clearCachedData?: boolean }) => Promise<{ revoked: boolean }>;
  clearLocalGoogleData: (clearAllAccounts?: boolean) => Promise<void>;
  exportLocalSnapshot: () => Promise<LocalGoogleExportSnapshot | null>;
  syncConnectivity: (isOnline: boolean) => void;
}

function hasAnyCachedYouTubeRecords(dataset: GoogleAccountCachedDataset | null): boolean {
  if (!dataset) return false;
  return Boolean(
    dataset.channel ||
      dataset.subscriptions.length > 0 ||
      dataset.playlists.length > 0
  );
}

let bootStarted = false;

export const useGoogleAccountStore = create<GoogleAccountState>()((set, get) => ({
  initialized: false,
  status: 'disconnected',
  profile: null,
  hasInMemoryToken: false,
  tokenExpiresAt: null,
  dataset: null,
  playlistItemsById: {},
  selectedPlaylistId: null,
  activeTab: 'channel',
  error: null,
  isSyncing: false,

  setActiveTab: (activeTab) => set({ activeTab }),
  setSelectedPlaylistId: (selectedPlaylistId) => set({ selectedPlaylistId }),

  init: () => {
    if (typeof window === 'undefined' || bootStarted) return () => {};
    bootStarted = true;

    const boot = async () => {
      // 1. Resolve redirect auth flow (iOS/Mobile/PWA standalone return) first
      const redirectOutcome = await resolveRedirectAuthOnStartup();
      if (redirectOutcome?.profile) {
        const sub = redirectOutcome.profile.id;
        const dataset = await youtubeAccountRepository.loadCachedDataset(sub);
        const tokenValid = hasValidInMemoryYouTubeToken(sub);
        set({
          initialized: true,
          profile: redirectOutcome.profile,
          dataset,
          status: redirectOutcome.status,
          hasInMemoryToken: tokenValid,
          tokenExpiresAt: getInMemoryTokenExpiry(sub),
          error: redirectOutcome.error ?? null,
        });
        if (redirectOutcome.accessTokenGranted) {
          void get().refreshAllData(false);
        }
      } else {
        // 2. Restore local profile snapshot from Dexie without fabricating an active OAuth token
        const cachedAccount = await googleLocalRepository.getLatestAccount();
        if (cachedAccount) {
          const dataset = await youtubeAccountRepository.loadCachedDataset(cachedAccount.id);
          const isOffline = navigator.onLine === false;
          const nextStatus: GoogleConnectionStatus = isOffline && hasAnyCachedYouTubeRecords(dataset)
            ? 'offline-with-cache'
            : cachedAccount.youtubeAuthorizationState === 'authorized-before'
              ? 'token-expired'
              : cachedAccount.youtubeAuthorizationState === 'revoked'
                ? 'permission-denied'
                : 'google-signed-in';
          set({
            initialized: true,
            profile: cachedAccount,
            dataset,
            status: nextStatus,
            hasInMemoryToken: false,
            tokenExpiresAt: null,
            error: redirectOutcome?.error ?? null,
          });
        } else {
          set({
            initialized: true,
            status: redirectOutcome?.status ?? 'disconnected',
            error: redirectOutcome?.error ?? null,
          });
        }
      }
    };

    void boot();

    const unsubAuth = subscribeFirebaseIdentity(async (nextProfile) => {
      const prevSub = get().profile?.id;
      if (!nextProfile) return;

      if (prevSub && prevSub !== nextProfile.id) {
        abortAllGoogleAccountRequests();
        clearInMemoryYouTubeToken();
        set({ playlistItemsById: {}, selectedPlaylistId: null });
      }

      const dataset = await youtubeAccountRepository.loadCachedDataset(nextProfile.id);
      const tokenValid = hasValidInMemoryYouTubeToken(nextProfile.id);
      const hasCache = hasAnyCachedYouTubeRecords(dataset);
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

      set((state) => ({
        profile: nextProfile,
        dataset,
        hasInMemoryToken: tokenValid,
        tokenExpiresAt: getInMemoryTokenExpiry(nextProfile.id),
        status: tokenValid
          ? 'youtube-authorized'
          : offline && hasCache
            ? 'offline-with-cache'
            : state.status === 'permission-denied' || state.status === 'error'
              ? state.status
              : nextProfile.youtubeAuthorizationState === 'authorized-before'
                ? 'token-expired'
                : 'google-signed-in',
      }));
    });

    return () => {
      unsubAuth();
      bootStarted = false;
    };
  },

  signInWithGoogle: async () => {
    set({ status: 'loading', error: null });
    const res = await signInGoogleIdentity();
    if (res.redirectStarted) return;

    if (res.profile) {
      const dataset = await youtubeAccountRepository.loadCachedDataset(res.profile.id);
      set({
        status: res.status,
        profile: res.profile,
        dataset,
        hasInMemoryToken: hasValidInMemoryYouTubeToken(res.profile.id),
        tokenExpiresAt: getInMemoryTokenExpiry(res.profile.id),
        error: res.error ?? null,
      });
    } else {
      const latest = await googleLocalRepository.getLatestAccount();
      set({
        status: latest ? get().status : res.status,
        error: res.error ?? null,
      });
    }
  },

  connectYouTubeReadOnly: async () => {
    const current = get().profile;
    set({ status: 'loading', error: null });
    const res = await authorizeYouTubeReadOnly(current?.email, current?.id);
    if (res.redirectStarted) return;

    if (res.profile) {
      const dataset = await youtubeAccountRepository.loadCachedDataset(res.profile.id);
      const tokenValid = hasValidInMemoryYouTubeToken(res.profile.id);
      set({
        status: res.status,
        profile: res.profile,
        dataset,
        hasInMemoryToken: tokenValid,
        tokenExpiresAt: getInMemoryTokenExpiry(res.profile.id),
        error: res.error ?? null,
      });
      if (res.accessTokenGranted && tokenValid) {
        await get().refreshAllData(false);
      }
    } else {
      set({
        status: res.status,
        hasInMemoryToken: false,
        tokenExpiresAt: null,
        error: res.error ?? null,
      });
    }
  },

  refreshAllData: async (forceRefresh = true) => {
    const profile = get().profile;
    if (!profile) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const hasCache = hasAnyCachedYouTubeRecords(get().dataset);
      set({
        status: hasCache ? 'offline-with-cache' : 'error',
        error: {
          code: 'offline',
          message: hasCache
            ? 'Device is offline. Showing locally cached YouTube data.'
            : 'Device is offline and no cached YouTube data exists yet.',
          recoverable: true,
        },
      });
      return;
    }

    if (!hasValidInMemoryYouTubeToken(profile.id)) {
      set({
        status: 'token-expired',
        hasInMemoryToken: false,
        tokenExpiresAt: null,
        error: {
          code: 'token-expired',
          message: 'Temporary access token is missing or expired. Reconnect YouTube read-only to refresh.',
          recoverable: true,
        },
      });
      return;
    }

    set({ isSyncing: true, error: null });
    try {
      const dataset = await youtubeAccountRepository.syncInitialAccountData(profile.id, {
        forceRefresh,
      });
      set({
        dataset,
        status: 'youtube-authorized',
        hasInMemoryToken: hasValidInMemoryYouTubeToken(profile.id),
        tokenExpiresAt: getInMemoryTokenExpiry(profile.id),
        isSyncing: false,
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        set({ isSyncing: false });
        return;
      }
      const dataset = await youtubeAccountRepository.loadCachedDataset(profile.id);
      const hasCache = hasAnyCachedYouTubeRecords(dataset);
      if (err instanceof YouTubeDataApiError) {
        const nextStatus = mapApiErrorCodeToStatus(err.code, hasCache);
        set({
          dataset,
          status: nextStatus,
          hasInMemoryToken: hasValidInMemoryYouTubeToken(profile.id),
          tokenExpiresAt: getInMemoryTokenExpiry(profile.id),
          error: {
            code: err.code,
            message: err.message,
            recoverable: err.code !== 'not-configured',
          },
          isSyncing: false,
        });
      } else {
        set({
          dataset,
          status: 'error',
          error: {
            code: 'unknown',
            message: err instanceof Error ? err.message : 'Failed to refresh YouTube data.',
            recoverable: true,
          },
          isSyncing: false,
        });
      }
    }
  },

  loadMoreSubscriptions: async () => {
    const profile = get().profile;
    if (!profile) return;
    set({ isSyncing: true, error: null });
    try {
      const dataset = await youtubeAccountRepository.loadMoreSubscriptions(profile.id);
      set({ dataset, isSyncing: false });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        set({ isSyncing: false });
        return;
      }
      const code = err instanceof YouTubeDataApiError ? err.code : 'unknown';
      set({
        status: mapApiErrorCodeToStatus(code, hasAnyCachedYouTubeRecords(get().dataset)),
        hasInMemoryToken: hasValidInMemoryYouTubeToken(profile.id),
        error: {
          code,
          message: err instanceof Error ? err.message : 'Failed to load more subscriptions.',
          recoverable: true,
        },
        isSyncing: false,
      });
    }
  },

  loadMorePlaylists: async () => {
    const profile = get().profile;
    if (!profile) return;
    set({ isSyncing: true, error: null });
    try {
      const dataset = await youtubeAccountRepository.loadMorePlaylists(profile.id);
      set({ dataset, isSyncing: false });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        set({ isSyncing: false });
        return;
      }
      const code = err instanceof YouTubeDataApiError ? err.code : 'unknown';
      set({
        status: mapApiErrorCodeToStatus(code, hasAnyCachedYouTubeRecords(get().dataset)),
        hasInMemoryToken: hasValidInMemoryYouTubeToken(profile.id),
        error: {
          code,
          message: err instanceof Error ? err.message : 'Failed to load more playlists.',
          recoverable: true,
        },
        isSyncing: false,
      });
    }
  },

  openPlaylist: async (playlistId, opts) => {
    const profile = get().profile;
    set({ selectedPlaylistId: playlistId });
    if (!profile) return;

    set((state) => ({
      playlistItemsById: {
        ...state.playlistItemsById,
        [playlistId]: {
          items: state.playlistItemsById[playlistId]?.items ?? [],
          nextPageToken: state.playlistItemsById[playlistId]?.nextPageToken,
          fetchedAt: state.playlistItemsById[playlistId]?.fetchedAt,
          loading: true,
          error: null,
        },
      },
    }));

    try {
      const result = await youtubeAccountRepository.loadPlaylistItems(profile.id, playlistId, opts);
      set((state) => ({
        playlistItemsById: {
          ...state.playlistItemsById,
          [playlistId]: {
            items: result.items,
            nextPageToken: result.nextPageToken,
            fetchedAt: result.fetchedAt,
            loading: false,
            error: null,
          },
        },
      }));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      const code = err instanceof YouTubeDataApiError ? err.code : 'unknown';
      set((state) => ({
        hasInMemoryToken: hasValidInMemoryYouTubeToken(profile.id),
        status:
          code === 'token-expired' || code === 'unauthorized'
            ? 'token-expired'
            : state.status,
        playlistItemsById: {
          ...state.playlistItemsById,
          [playlistId]: {
            items: state.playlistItemsById[playlistId]?.items ?? [],
            nextPageToken: state.playlistItemsById[playlistId]?.nextPageToken,
            fetchedAt: state.playlistItemsById[playlistId]?.fetchedAt,
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to load playlist items.',
          },
        },
      }));
    }
  },

  disconnect: async (opts) => {
    abortAllGoogleAccountRequests();
    const sub = get().profile?.id;
    const res = await disconnectGoogleSession({
      sub,
      revokeRemotePermission: opts?.revokeRemotePermission,
      clearCachedData: opts?.clearCachedData,
    });

    if (opts?.clearCachedData || !sub) {
      set({
        status: 'disconnected',
        profile: null,
        hasInMemoryToken: false,
        tokenExpiresAt: null,
        dataset: null,
        playlistItemsById: {},
        selectedPlaylistId: null,
        error: null,
      });
    } else {
      const dataset = await youtubeAccountRepository.loadCachedDataset(sub);
      set({
        status: opts?.revokeRemotePermission ? 'permission-denied' : 'token-expired',
        profile: dataset.account,
        dataset,
        hasInMemoryToken: false,
        tokenExpiresAt: null,
        error: null,
      });
    }
    return res;
  },

  clearLocalGoogleData: async (clearAllAccounts = false) => {
    abortAllGoogleAccountRequests();
    clearInMemoryYouTubeToken();
    const sub = get().profile?.id;

    if (clearAllAccounts) {
      await googleLocalRepository.clearAllGoogleCaches();
      set({
        status: 'disconnected',
        profile: null,
        hasInMemoryToken: false,
        tokenExpiresAt: null,
        dataset: null,
        playlistItemsById: {},
        selectedPlaylistId: null,
        error: null,
      });
      return;
    }

    if (sub) {
      const keepIdentity = Boolean(get().profile);
      await googleLocalRepository.clearAccountCache(sub, { keepAccountRecord: keepIdentity });
      const dataset = await youtubeAccountRepository.loadCachedDataset(sub);
      set({
        status: keepIdentity ? 'google-signed-in' : 'disconnected',
        dataset: keepIdentity ? dataset : null,
        hasInMemoryToken: false,
        tokenExpiresAt: null,
        playlistItemsById: {},
        selectedPlaylistId: null,
        error: null,
      });
    }
  },

  exportLocalSnapshot: async () => {
    const sub = get().profile?.id;
    if (!sub) return null;
    return googleLocalRepository.exportAccountSnapshot(sub);
  },

  syncConnectivity: (isOnline) => {
    const { profile, dataset, status } = get();
    if (!profile) return;
    const hasCache = hasAnyCachedYouTubeRecords(dataset);
    if (!isOnline && hasCache) {
      set({ status: 'offline-with-cache' });
    } else if (isOnline && status === 'offline-with-cache') {
      const tokenValid = hasValidInMemoryYouTubeToken(profile.id);
      set({
        status: tokenValid
          ? 'youtube-authorized'
          : profile.youtubeAuthorizationState === 'authorized-before'
            ? 'token-expired'
            : 'google-signed-in',
      });
    }
  },
}));
