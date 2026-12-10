'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowLeft,
  ExternalLink,
  Info,
  KeyRound,
  ListMusic,
  RefreshCw,
  Settings,
  Tv,
  Users,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { YouTubeVideoRow } from '@/components/shared/youtube/youtube-video-row';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import { useGoogleAccountStore, type GoogleHomeTab } from '@/stores/google-account-store';
import { useT } from '@/stores/preferences-store';

function formatCount(raw?: string | number): string {
  if (raw === undefined || raw === null || raw === '') return '0';
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return String(raw);
  return new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n);
}

function formatRefreshTime(ms: number | undefined, locale: string, fallback: string): string {
  if (!ms || ms <= 0) return fallback;
  try {
    return new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-US', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function YouTubeGoogleSection() {
  const { t, locale } = useT();
  const initialized = useGoogleAccountStore((s) => s.initialized);
  const status = useGoogleAccountStore((s) => s.status);
  const profile = useGoogleAccountStore((s) => s.profile);
  const hasInMemoryToken = useGoogleAccountStore((s) => s.hasInMemoryToken);
  const dataset = useGoogleAccountStore((s) => s.dataset);
  const activeTab = useGoogleAccountStore((s) => s.activeTab);
  const selectedPlaylistId = useGoogleAccountStore((s) => s.selectedPlaylistId);
  const playlistItemsById = useGoogleAccountStore((s) => s.playlistItemsById);
  const isSyncing = useGoogleAccountStore((s) => s.isSyncing);
  const error = useGoogleAccountStore((s) => s.error);

  const setActiveTab = useGoogleAccountStore((s) => s.setActiveTab);
  const setSelectedPlaylistId = useGoogleAccountStore((s) => s.setSelectedPlaylistId);
  const connectYouTubeReadOnly = useGoogleAccountStore((s) => s.connectYouTubeReadOnly);
  const refreshAllData = useGoogleAccountStore((s) => s.refreshAllData);
  const loadMoreSubscriptions = useGoogleAccountStore((s) => s.loadMoreSubscriptions);
  const loadMorePlaylists = useGoogleAccountStore((s) => s.loadMorePlaylists);
  const openPlaylist = useGoogleAccountStore((s) => s.openPlaylist);

  if (!initialized) return null;

  const hasCachedData = Boolean(
    dataset?.channel ||
      (dataset?.subscriptions.length ?? 0) > 0 ||
      (dataset?.playlists.length ?? 0) > 0
  );

  // When no Google identity is signed in and no cached dataset exists, render a quiet optional link bar
  if (!profile && !hasCachedData) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-2 border-y border-border/70 py-2.5">
        <p className="text-xs text-muted-foreground">{t.google.homeTeaserDesc}</p>
        <Button size="xs" variant="outline" asChild className="whitespace-nowrap shrink-0">
          <Link href="/settings">
            <Settings className="h-3 w-3" aria-hidden="true" />
            <span>{t.google.openSettingsBtn}</span>
          </Link>
        </Button>
      </section>
    );
  }

  const sub = profile?.id ?? '';
  const subsMeta = sub ? dataset?.meta[`${sub}:subscriptions:all`] : undefined;
  const playlistsMeta = sub ? dataset?.meta[`${sub}:playlists:all`] : undefined;
  const latestRefreshMs = Math.max(
    dataset?.meta[`${sub}:channel:all`]?.fetchedAt ?? 0,
    subsMeta?.fetchedAt ?? 0,
    playlistsMeta?.fetchedAt ?? 0
  );

  const selectedPlaylist = dataset?.playlists.find((p) => p.playlistId === selectedPlaylistId);
  const selectedPlaylistState = selectedPlaylistId ? playlistItemsById[selectedPlaylistId] : undefined;

  const tabs: Array<{
    id: GoogleHomeTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'channel', label: t.google.tabChannel, icon: Tv },
    { id: 'subscriptions', label: t.google.tabSubscriptions, icon: Users },
    { id: 'playlists', label: t.google.tabPlaylists, icon: ListMusic },
    { id: 'unavailable', label: t.google.tabUnsupported, icon: Info },
  ];

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t.google.homeSectionTitle}</h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            <span>{profile?.name || profile?.email || t.google.identityLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{status === 'offline-with-cache' ? t.google.offlineCopy : t.google.cachedOnDevice}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {t.google.lastRefreshed}:{' '}
              {formatRefreshTime(latestRefreshMs, locale, t.google.neverRefreshed)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {!hasInMemoryToken ? (
            <Button
              size="xs"
              onClick={() => void connectYouTubeReadOnly()}
              disabled={status === 'loading'}
              className="whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3 w-3" aria-hidden="true" />
              <span>
                {profile?.youtubeAuthorizationState === 'authorized-before'
                  ? t.google.reconnectBtn
                  : t.google.connectYoutubeBtn}
              </span>
            </Button>
          ) : (
            <Button
              size="xs"
              variant="outline"
              onClick={() => void refreshAllData(true)}
              disabled={isSyncing}
              className="whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{t.google.refreshBtn}</span>
            </Button>
          )}
          <Button size="xs" variant="ghost" asChild className="whitespace-nowrap shrink-0">
            <Link href="/settings">
              <Settings className="h-3 w-3" aria-hidden="true" />
              <span>{t.google.openSettingsBtn}</span>
            </Link>
          </Button>
        </div>
      </div>

      {status === 'offline-with-cache' && (
        <div className="flex items-center gap-2 border-y border-warning/35 bg-warning/5 px-3 py-2 text-xs text-foreground">
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>{t.google.statusOfflineCache}</span>
        </div>
      )}

      {status === 'token-expired' && hasCachedData && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span>{t.google.tokenExpiredBanner}</span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => void connectYouTubeReadOnly()}
            className="whitespace-nowrap shrink-0"
          >
            {t.google.reconnectBtn}
          </Button>
        </div>
      )}

      {error && status === 'error' && (
        <div className="border-y border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error.message}
        </div>
      )}

      {/* Segmented Interactive Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-[8px] border border-border bg-muted/50 p-1 w-full sm:w-fit max-w-full">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id !== 'playlists') {
                  setSelectedPlaylistId(null);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] ${
                active
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content: My Channel */}
      {activeTab === 'channel' && (
        <div className="rounded-[10px] border border-border bg-card/70 p-4">
          {dataset?.channel ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                {dataset.channel.thumbnailUrl ? (
                  <Image
                    src={dataset.channel.thumbnailUrl}
                    alt={dataset.channel.title || 'Channel avatar'}
                    width={48}
                    height={48}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-full object-cover border border-border"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                    <Tv className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <h3 className="text-sm font-semibold text-foreground truncate">
                      {dataset.channel.title}
                    </h3>
                    {dataset.channel.customUrl && (
                      <span className="text-xs text-muted-foreground">{dataset.channel.customUrl}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground font-mono tabular-nums">
                    <span>
                      {formatCount(dataset.channel.subscriberCount)} {t.google.subscribersLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatCount(dataset.channel.videoCount)} {t.google.videosLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatCount(dataset.channel.viewCount)} {t.google.viewsLabel}
                    </span>
                  </div>
                  {dataset.channel.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {dataset.channel.description}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dataset.channel.uploadsPlaylistId && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setActiveTab('playlists');
                      void openPlaylist(dataset.channel!.uploadsPlaylistId!);
                    }}
                    className="whitespace-nowrap shrink-0"
                  >
                    <ListMusic className="h-3 w-3" aria-hidden="true" />
                    <span>{t.google.tabPlaylists}</span>
                  </Button>
                )}
                <Button size="xs" variant="ghost" asChild className="whitespace-nowrap shrink-0">
                  <a
                    href={`https://www.youtube.com/channel/${encodeURIComponent(dataset.channel.channelId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    <span>{t.google.openOnYoutube}</span>
                  </a>
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t.google.noChannelFound}</p>
          )}
        </div>
      )}

      {/* Tab Content: Subscriptions */}
      {activeTab === 'subscriptions' && (
        <div className="space-y-3">
          {(dataset?.subscriptions.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">{t.google.noSubscriptions}</p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {dataset!.subscriptions.map((subItem) => (
                <a
                  key={subItem.id}
                  href={`https://www.youtube.com/channel/${encodeURIComponent(subItem.channelId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 rounded-[8px] border border-border bg-card/60 p-2.5 transition-colors hover:bg-accent/50"
                >
                  {subItem.thumbnailUrl ? (
                    <Image
                      src={subItem.thumbnailUrl}
                      alt={subItem.channelTitle || 'Subscribed channel'}
                      width={36}
                      height={36}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 shrink-0 rounded-full object-cover border border-border"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <Users className="h-4 w-4" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-foreground truncate">
                      {subItem.channelTitle || subItem.channelId}
                    </p>
                    <p className="text-[11px] text-muted-foreground font-mono tabular-nums truncate">
                      {subItem.totalItemCount !== undefined
                        ? `${formatCount(subItem.totalItemCount)} ${t.google.videosLabel}`
                        : t.google.openOnYoutube}
                    </p>
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}

          {subsMeta?.pageToken && hasInMemoryToken && (
            <div>
              <Button
                size="xs"
                variant="outline"
                onClick={() => void loadMoreSubscriptions()}
                disabled={isSyncing}
              >
                {isSyncing ? t.google.loading : t.google.loadMore}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Playlists + Lazy Playlist Detail */}
      {activeTab === 'playlists' && (
        <div className="space-y-3">
          {selectedPlaylistId ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setSelectedPlaylistId(null)}
                    className="whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                    <span>{t.google.backToPlaylists}</span>
                  </Button>
                  <h3 className="text-xs font-semibold text-foreground truncate">
                    {selectedPlaylist?.title || selectedPlaylistId}
                  </h3>
                </div>
                {hasInMemoryToken && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => void openPlaylist(selectedPlaylistId, { forceRefresh: true })}
                    disabled={selectedPlaylistState?.loading}
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${selectedPlaylistState?.loading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{t.google.refreshBtn}</span>
                  </Button>
                )}
              </div>

              {selectedPlaylistState?.error && (
                <p className="text-xs text-destructive">{selectedPlaylistState.error}</p>
              )}

              {selectedPlaylistState?.loading && (selectedPlaylistState.items.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">{t.google.loading}</p>
              ) : (selectedPlaylistState?.items.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">{t.google.noPlaylistItems}</p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {selectedPlaylistState!.items
                    .filter((item): item is typeof item & { videoId: string } => Boolean(item.videoId))
                    .map((item) => {
                      const video: YouTubeVideoItem = {
                        videoId: item.videoId,
                        title: item.title || item.videoId,
                        channelId: item.channelId ?? '',
                        channelTitle: item.channelTitle ?? '',
                        thumbnailUrl: item.thumbnailUrl ?? '',
                        durationLabel: item.durationLabel,
                        metadataFetchedAt: item.fetchedAt,
                      };
                      return <YouTubeVideoRow key={item.id} video={video} />;
                    })}
                </div>
              )}

              {selectedPlaylistState?.nextPageToken && hasInMemoryToken && (
                <div>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => void openPlaylist(selectedPlaylistId, { loadMore: true })}
                    disabled={selectedPlaylistState.loading}
                  >
                    {selectedPlaylistState.loading ? t.google.loading : t.google.loadMore}
                  </Button>
                </div>
              )}
            </div>
          ) : (dataset?.playlists.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">{t.google.noPlaylists}</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {dataset!.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void openPlaylist(pl.playlistId)}
                    className="flex items-center gap-3 rounded-[8px] border border-border bg-card/60 p-2.5 text-left transition-colors hover:bg-accent/50 cursor-pointer"
                  >
                    {pl.thumbnailUrl ? (
                      <Image
                        src={pl.thumbnailUrl}
                        alt={pl.title}
                        width={80}
                        height={48}
                        referrerPolicy="no-referrer"
                        className="h-12 w-20 shrink-0 rounded-[4px] object-cover border border-border"
                      />
                    ) : (
                      <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-[4px] bg-muted text-muted-foreground">
                        <ListMusic className="h-4 w-4" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-medium text-foreground truncate">{pl.title}</p>
                      <p className="text-[11px] text-muted-foreground font-mono tabular-nums truncate">
                        {pl.itemCount !== undefined ? `${pl.itemCount} ${t.google.videosLabel}` : ''}
                        {pl.itemCount !== undefined && pl.privacyStatus ? ' · ' : ''}
                        {pl.privacyStatus ?? ''}
                      </p>
                    </div>
                  </button>
                ))}
              </div>

              {playlistsMeta?.pageToken && hasInMemoryToken && (
                <div>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => void loadMorePlaylists()}
                    disabled={isSyncing}
                  >
                    {isSyncing ? t.google.loading : t.google.loadMore}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab Content: Truthful Unsupported Data States */}
      {activeTab === 'unavailable' && (
        <div className="rounded-[10px] border border-border bg-card/70 p-4 space-y-3 text-xs">
          <div className="space-y-1">
            <h3 className="font-semibold text-foreground">{t.google.unsupportedHistoryTitle}</h3>
            <p className="text-muted-foreground leading-relaxed">{t.google.unsupportedHistoryBody}</p>
          </div>
          <div className="border-t border-border pt-3 space-y-1">
            <h3 className="font-semibold text-foreground">{t.google.unsupportedFeedTitle}</h3>
            <p className="text-muted-foreground leading-relaxed">{t.google.unsupportedFeedBody}</p>
          </div>
          <p className="border-t border-border pt-3 text-[11px] text-muted-foreground">
            {t.google.localPlaybackNote}
          </p>
        </div>
      )}
    </section>
  );
}
