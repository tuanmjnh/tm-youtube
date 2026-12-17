'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Bookmark,
  ExternalLink,
  FolderOpen,
  Headphones,
  History,
  ListMusic,
  Loader2,
  Music,
  Play,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Artwork } from '@/components/shared/artwork';
import { EmptyState } from '@/components/shared/empty-state';
import { IconButton } from '@/components/shared/icon-button';
import { StatusBadge } from '@/components/shared/status-badge';
import { formatBytes, formatRelativeDate } from '@/lib/formatters';
import {
  db,
  type DownloadJobRecord,
  type HistoryRecord,
  type PlaylistRecord,
  type TrackRecord,
  type YouTubeBookmarkRecord,
} from '@/storage/db/mediaDb';
import {
  ensureAudioTrack,
  exportDownloadToDevice,
  isAudioDownload,
  shouldCreateAudioTrack,
} from '@/modules/downloader/transfer/transferManager';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import type { YouTubeVideoItem } from '@/modules/youtube/domain/types';
import {
  isModifiedMouseEvent,
  triggerYouTubeListen,
  triggerYouTubeVideoSelection,
  warmYouTubeIframeApi,
} from '@/modules/youtube/utils/selectYouTubeVideo';
import { youtubeWatchHref } from '@/modules/youtube/utils/youtubeFormat';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

function extractYouTubeVideoId(trackId: string): string | null {
  return trackId.startsWith('trk_yt_') ? trackId.slice('trk_yt_'.length) : null;
}

function isVideoDownloadFile(file: DownloadJobRecord): boolean {
  return (
    Boolean(file.opfsKey) &&
    !isAudioDownload(file) &&
    (Boolean(file.outputMimeType?.startsWith('video/')) ||
      /\.(mp4|webm|mov|m4v|mkv|ts)$/i.test(file.outputName))
  );
}

function buildAudioTrackFromVideoJob(file: DownloadJobRecord): TrackRecord {
  return {
    id: `trk_vid_audio_${file.id}`,
    title: file.sourceTitle || file.outputName,
    artist: file.creator || 'Local Video',
    artworkUrl: file.thumbnailUrl,
    durationSeconds: file.durationSeconds,
    mimeType: (file.outputMimeType || 'audio/mp4').replace(/^video\//, 'audio/'),
    sourceType: 'opfs-file',
    sourceProviderId: file.providerId,
    opfsKey: file.opfsKey,
    fileSizeBytes: file.bytesDownloaded,
    rights: 'user-owned',
    createdAt: file.createdAt,
  };
}

export default function LibraryPage() {
  const { t, locale } = useT();
  const openVideoModal = useUiStore((s) => s.openVideoModal);
  const setFullPlayerOpen = useUiStore((s) => s.setFullPlayerOpen);
  const [search, setSearch] = React.useState('');
  const [tracks, setTracks] = React.useState<TrackRecord[]>([]);
  const [files, setFiles] = React.useState<DownloadJobRecord[]>([]);
  const [playlists, setPlaylists] = React.useState<PlaylistRecord[]>([]);
  const [history, setHistory] = React.useState<HistoryRecord[]>([]);
  const [bookmarks, setBookmarks] = React.useState<YouTubeBookmarkRecord[]>([]);
  const [listeningId, setListeningId] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    const [t, f, p, h, b] = await Promise.all([
      db.tracks.orderBy('createdAt').reverse().toArray(),
      db.downloadJobs.where('status').equals('completed').reverse().toArray(),
      db.playlists.orderBy('updatedAt').reverse().toArray(),
      db.history.orderBy('playedAt').reverse().limit(40).toArray(),
      db.youtubeBookmarks.orderBy('addedAt').reverse().toArray(),
    ]);
    setTracks(t);
    setFiles(f);
    setPlaylists(p);
    setHistory(h);
    setBookmarks(b);
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      db.tracks.orderBy('createdAt').reverse().toArray(),
      db.downloadJobs.where('status').equals('completed').reverse().toArray(),
      db.playlists.orderBy('updatedAt').reverse().toArray(),
      db.history.orderBy('playedAt').reverse().limit(40).toArray(),
      db.youtubeBookmarks.orderBy('addedAt').reverse().toArray(),
    ])
      .then(([t, f, p, h, b]) => {
        if (!active) return;
        setTracks(t);
        setFiles(f);
        setPlaylists(p);
        setHistory(h);
        setBookmarks(b);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const tracksById = React.useMemo(
    () => new Map(tracks.map((tr) => [tr.id, tr])),
    [tracks]
  );

  const handleListenYoutube = async (video: YouTubeVideoItem, busyKey: string) => {
    if (listeningId) return;
    setListeningId(busyKey);
    try {
      await triggerYouTubeListen(video, {
        preparing: t.youtube.listenPreparing,
        downloading: t.youtube.listenDownloading,
        error: t.youtube.listenError,
      });
    } finally {
      setListeningId(null);
    }
  };

  const q = search.trim().toLowerCase();

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            {t.library.title}
          </h1>
          <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
            {t.library.subtitle}
          </p>
        </div>

        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t.library.searchPlaceholder}
          aria-label={t.library.searchPlaceholder}
          className="sm:w-64"
        />
      </div>

      <Tabs defaultValue="audio">
        <TabsList className="w-full sm:w-fit flex-wrap justify-start">
          <TabsTrigger value="audio" className="min-h-[34px] sm:min-h-0">
            {t.library.tabAudio} ({tracks.length})
          </TabsTrigger>
          <TabsTrigger value="files" className="min-h-[34px] sm:min-h-0">
            {t.library.tabFiles} ({files.length})
          </TabsTrigger>
          <TabsTrigger value="playlists" className="min-h-[34px] sm:min-h-0">
            {t.library.tabPlaylists} ({playlists.length})
          </TabsTrigger>
          <TabsTrigger value="history" className="min-h-[34px] sm:min-h-0">
            {t.library.tabHistory} ({history.length})
          </TabsTrigger>
          <TabsTrigger value="youtube" className="min-h-[34px] sm:min-h-0">
            {t.library.tabYoutube} ({bookmarks.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="audio">
          {tracks.length === 0 ? (
            <EmptyState
              icon={Music}
              title={t.library.emptyAudioTitle}
              description={t.library.emptyAudioDesc}
              action={
                <Button size="sm" asChild>
                  <Link href="/downloads">{t.library.addAudio}</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardContent className="p-3 divide-y divide-border">
                {tracks
                  .filter((tr) => !q || tr.title.toLowerCase().includes(q))
                  .map((track) => {
                    const ytVideoId = extractYouTubeVideoId(track.id);
                    const matchingVideoJob = track.opfsKey
                      ? files.find((f) => f.opfsKey === track.opfsKey && isVideoDownloadFile(f))
                      : undefined;
                    const ytVideoPayload = ytVideoId
                      ? {
                          videoId: ytVideoId,
                          title: track.title,
                          thumbnailUrl: track.artworkUrl ?? '',
                          channelTitle: track.artist || 'YouTube',
                        }
                      : null;

                    return (
                      <div key={track.id} className="flex flex-col gap-2.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <Artwork
                            src={track.artworkUrl}
                            alt={track.title}
                            kind={
                              ytVideoId
                                ? 'youtube'
                                : track.sourceType === 'podcast'
                                  ? 'podcast'
                                  : 'audio'
                            }
                            size="xs"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-medium">{track.title}</p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {track.artist || 'Local Audio'} · {track.sourceType}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {ytVideoPayload && (
                            <Button size="xs" asChild>
                              <Link
                                href={youtubeWatchHref(ytVideoPayload.videoId)}
                                onPointerEnter={warmYouTubeIframeApi}
                                onClick={(event) => {
                                  if (isModifiedMouseEvent(event)) return;
                                  triggerYouTubeVideoSelection(ytVideoPayload);
                                }}
                                title={t.youtube.watchWithVideo}
                                aria-label={`${t.youtube.watchWithVideo}: ${track.title}`}
                              >
                                <Play className="h-3 w-3" aria-hidden="true" />
                                <span>{t.youtube.watch}</span>
                              </Link>
                            </Button>
                          )}
                          {!ytVideoPayload && matchingVideoJob?.opfsKey && (
                            <Button
                              size="xs"
                              title={t.youtube.watchWithVideo}
                              aria-label={`${t.youtube.watchWithVideo}: ${track.title}`}
                              onClick={() =>
                                openVideoModal({
                                  title: matchingVideoJob.sourceTitle || matchingVideoJob.outputName,
                                  opfsKey: matchingVideoJob.opfsKey,
                                  isHls: false,
                                  mimeType: matchingVideoJob.outputMimeType,
                                  trackId: track.id,
                                  artist: track.artist || matchingVideoJob.creator,
                                  durationSeconds: track.durationSeconds ?? matchingVideoJob.durationSeconds,
                                })
                              }
                            >
                              <Play className="h-3 w-3" aria-hidden="true" />
                              <span>{t.youtube.watch}</span>
                            </Button>
                          )}
                          <Button
                            size="xs"
                            variant={ytVideoPayload || matchingVideoJob ? 'outline' : 'default'}
                            title={t.youtube.listenAudioOnly}
                            aria-label={`${t.youtube.listenAudioOnly}: ${track.title}`}
                            onClick={() => {
                              void playerCoordinator.selectTrack(track, tracks, {
                                autoplay: true,
                                origin: 'user-action',
                              });
                              setFullPlayerOpen(true);
                            }}
                          >
                            <Headphones className="h-3 w-3" aria-hidden="true" />
                            <span>{t.youtube.listen}</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="files">
          {files.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={t.library.emptyFilesTitle}
              description={t.library.emptyFilesDesc}
              action={
                <Button size="sm" asChild>
                  <Link href="/downloads">{t.common.openDownloads}</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardContent className="p-3 divide-y divide-border">
                {files
                  .filter((f) => !q || f.outputName.toLowerCase().includes(q))
                  .map((file) => {
                    const isVideoFile = isVideoDownloadFile(file);
                    const isAudioFile = shouldCreateAudioTrack(file) && Boolean(file.opfsKey);
                    return (
                      <div key={file.id} className="flex flex-col gap-2.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium">{file.outputName}</p>
                          <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {formatBytes(file.bytesDownloaded)} · {formatRelativeDate(file.updatedAt, locale)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <StatusBadge
                            label={file.exportedToDevice ? t.downloads.savedToDevice : t.downloads.storedInApp}
                            tone={file.exportedToDevice ? 'neutral' : 'success'}
                          />
                          {isVideoFile && file.opfsKey && (
                            <>
                              <Button
                                size="xs"
                                title={t.youtube.watchWithVideo}
                                aria-label={`${t.youtube.watchWithVideo}: ${file.sourceTitle || file.outputName}`}
                                onClick={() =>
                                  openVideoModal({
                                    title: file.sourceTitle || file.outputName,
                                    opfsKey: file.opfsKey,
                                    isHls: false,
                                    mimeType: file.outputMimeType,
                                    trackId: `trk_vid_audio_${file.id}`,
                                    artist: file.creator,
                                    durationSeconds: file.durationSeconds,
                                  })
                                }
                              >
                                <Play className="h-3 w-3" aria-hidden="true" />
                                <span>{t.youtube.watch}</span>
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                title={t.youtube.listenAudioOnly}
                                aria-label={`${t.youtube.listenAudioOnly}: ${file.sourceTitle || file.outputName}`}
                                onClick={() => {
                                  const audioTrack = buildAudioTrackFromVideoJob(file);
                                  void playerCoordinator.selectTrack(audioTrack, [audioTrack], {
                                    autoplay: true,
                                    origin: 'user-action',
                                  });
                                  setFullPlayerOpen(true);
                                }}
                              >
                                <Headphones className="h-3 w-3" aria-hidden="true" />
                                <span>{t.youtube.listen}</span>
                              </Button>
                            </>
                          )}
                          {isAudioFile && !isVideoFile && (
                            <Button
                              size="xs"
                              title={t.youtube.listenAudioOnly}
                              aria-label={`${t.youtube.listenAudioOnly}: ${file.sourceTitle || file.outputName}`}
                              onClick={async () => {
                                const track = await ensureAudioTrack(file);
                                if (track) {
                                  void playerCoordinator.selectTrack(track, tracks, {
                                    autoplay: true,
                                    origin: 'user-action',
                                  });
                                  setFullPlayerOpen(true);
                                }
                              }}
                            >
                              <Headphones className="h-3 w-3" aria-hidden="true" />
                              <span>{t.youtube.listen}</span>
                            </Button>
                          )}
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={async () => {
                              const res = await exportDownloadToDevice(file.id);
                              if (res !== 'not-found') {
                                toast.success(t.common.exportedToDevice);
                                await loadAll();
                              }
                            }}
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>Save</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="playlists">
          {playlists.length === 0 ? (
            <EmptyState
              icon={ListMusic}
              title={t.library.emptyPlaylistsTitle}
              description={t.library.emptyPlaylistsDesc}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {playlists.map((pl) => (
                <Card key={pl.id} className="p-4 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{pl.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.library.updatedLabel} {formatRelativeDate(pl.updatedAt, locale)}
                    </p>
                  </div>
                  <IconButton
                    icon={Trash2}
                    label={t.library.deletePlaylistNamed.replace(
                      '{name}',
                      pl.name
                    )}
                    size="icon-sm"
                    onClick={async () => {
                      await db.playlists.delete(pl.id);
                      await loadAll();
                    }}
                  />
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="history">
          {history.length === 0 ? (
            <EmptyState
              icon={History}
              title={t.library.emptyHistoryTitle}
              description={t.library.emptyHistoryDesc}
            />
          ) : (
            <Card>
              <CardContent className="p-3 divide-y divide-border">
                {history
                  .filter((item) => !q || item.title.toLowerCase().includes(q))
                  .map((item) => {
                    const matchedTrack = tracksById.get(item.trackId);
                    const ytVideoId = extractYouTubeVideoId(item.trackId);
                    const ytItem: YouTubeVideoItem | null = ytVideoId
                      ? {
                          videoId: ytVideoId,
                          title: item.title,
                          channelId: '',
                          channelTitle: item.artist || 'YouTube',
                          thumbnailUrl: matchedTrack?.artworkUrl ?? '',
                          metadataFetchedAt: 0,
                        }
                      : null;

                    return (
                      <div key={item.id} className="flex flex-col gap-2.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium">{item.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {item.artist || t.library.audioFallback} · {formatRelativeDate(item.playedAt, locale)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {ytItem && (
                            <Button size="xs" asChild>
                              <Link
                                href={youtubeWatchHref(ytItem.videoId)}
                                onPointerEnter={warmYouTubeIframeApi}
                                onClick={(event) => {
                                  if (isModifiedMouseEvent(event)) return;
                                  triggerYouTubeVideoSelection(ytItem);
                                }}
                                title={t.youtube.watchWithVideo}
                                aria-label={`${t.youtube.watchWithVideo}: ${item.title}`}
                              >
                                <Play className="h-3 w-3" aria-hidden="true" />
                                <span>{t.youtube.watch}</span>
                              </Link>
                            </Button>
                          )}
                          {(matchedTrack || ytItem) && (
                            <Button
                              size="xs"
                              variant={ytItem ? 'outline' : 'default'}
                              disabled={listeningId === `hist_${item.id}`}
                              title={t.youtube.listenAudioOnly}
                              aria-label={`${t.youtube.listenAudioOnly}: ${item.title}`}
                              onClick={() => {
                                if (matchedTrack) {
                                  void playerCoordinator.selectTrack(matchedTrack, tracks, {
                                    autoplay: true,
                                    origin: 'user-action',
                                  });
                                  setFullPlayerOpen(true);
                                } else if (ytItem) {
                                  void handleListenYoutube(ytItem, `hist_${item.id}`);
                                }
                              }}
                            >
                              {listeningId === `hist_${item.id}` ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Headphones className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>{t.youtube.listen}</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="youtube">
          {bookmarks.length === 0 ? (
            <EmptyState
              icon={Bookmark}
              title={t.library.emptyYoutubeTitle}
              description={t.library.emptyYoutubeDesc}
              action={
                <Button size="sm" asChild>
                  <Link href="/">{t.common.browseYouTube}</Link>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {bookmarks
                .filter((bm) => !q || bm.title.toLowerCase().includes(q))
                .map((bm) => {
                  const ytVideo: YouTubeVideoItem = {
                    videoId: bm.videoId,
                    title: bm.title,
                    channelId: bm.channelId ?? '',
                    channelTitle: bm.channelTitle ?? 'YouTube',
                    thumbnailUrl: bm.thumbnailUrl ?? '',
                    durationLabel: bm.durationLabel,
                    metadataFetchedAt: bm.metadataFetchedAt ?? 0,
                  };
                  const watchHref = youtubeWatchHref(bm.videoId);
                  return (
                    <Card key={bm.id} className="overflow-hidden flex flex-col">
                      <Link
                        href={watchHref}
                        onPointerEnter={warmYouTubeIframeApi}
                        onClick={(event) => {
                          if (isModifiedMouseEvent(event)) return;
                          triggerYouTubeVideoSelection(ytVideo);
                        }}
                      >
                        <Artwork
                          src={bm.thumbnailUrl}
                          alt={bm.title}
                          kind="youtube"
                          aspectRatio="video"
                          size="full"
                          className="rounded-none border-0 border-b border-border"
                        />
                      </Link>
                      <div className="p-3 flex flex-1 flex-col justify-between gap-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={watchHref}
                              onPointerEnter={warmYouTubeIframeApi}
                              onClick={(event) => {
                                if (isModifiedMouseEvent(event)) return;
                                triggerYouTubeVideoSelection(ytVideo);
                              }}
                              className="line-clamp-2 text-[13px] font-medium hover:text-primary"
                            >
                              {bm.title}
                            </Link>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {bm.channelTitle || 'YouTube'}
                            </p>
                          </div>
                          <IconButton
                            icon={Trash2}
                            label={`Remove ${bm.title}`}
                            size="icon-sm"
                            onClick={async () => {
                              await db.youtubeBookmarks.delete(bm.id);
                              await loadAll();
                            }}
                          />
                        </div>

                        <div className="flex items-center gap-1.5 border-t border-border pt-2">
                          <Button size="xs" asChild>
                            <Link
                              href={watchHref}
                              onPointerEnter={warmYouTubeIframeApi}
                              onClick={(event) => {
                                if (isModifiedMouseEvent(event)) return;
                                triggerYouTubeVideoSelection(ytVideo);
                              }}
                              title={t.youtube.watchWithVideo}
                              aria-label={`${t.youtube.watchWithVideo}: ${bm.title}`}
                            >
                              <Play className="h-3 w-3" aria-hidden="true" />
                              <span>{t.youtube.watch}</span>
                            </Link>
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={listeningId === bm.id}
                            title={t.youtube.listenAudioOnly}
                            aria-label={`${t.youtube.listenAudioOnly}: ${bm.title}`}
                            onClick={() => void handleListenYoutube(ytVideo, bm.id)}
                          >
                            {listeningId === bm.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Headphones className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{t.youtube.listen}</span>
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
