'use client';

import * as React from 'react';
import Link from 'next/link';
import { Bookmark, ExternalLink, Film, FolderOpen, History, ListMusic, Music, Play, Trash2 } from 'lucide-react';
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
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import {
  StandaloneVideoModal,
  type StandaloneVideoTarget,
} from '@/modules/video/components/standalone-video-modal';
import { useT } from '@/stores/preferences-store';

export default function LibraryPage() {
  const { t } = useT();
  const [search, setSearch] = React.useState('');
  const [tracks, setTracks] = React.useState<TrackRecord[]>([]);
  const [files, setFiles] = React.useState<DownloadJobRecord[]>([]);
  const [playlists, setPlaylists] = React.useState<PlaylistRecord[]>([]);
  const [history, setHistory] = React.useState<HistoryRecord[]>([]);
  const [bookmarks, setBookmarks] = React.useState<YouTubeBookmarkRecord[]>([]);
  const [videoTarget, setVideoTarget] = React.useState<StandaloneVideoTarget | null>(null);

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
        <TabsList className="flex-wrap">
          <TabsTrigger value="audio">{t.library.tabAudio} ({tracks.length})</TabsTrigger>
          <TabsTrigger value="files">{t.library.tabFiles} ({files.length})</TabsTrigger>
          <TabsTrigger value="playlists">{t.library.tabPlaylists} ({playlists.length})</TabsTrigger>
          <TabsTrigger value="history">{t.library.tabHistory} ({history.length})</TabsTrigger>
          <TabsTrigger value="youtube">{t.library.tabYoutube} ({bookmarks.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="audio">
          {tracks.length === 0 ? (
            <EmptyState
              icon={Music}
              title="No local audio tracks"
              description="Import files or download permitted audio in Music or Downloads."
              action={
                <Button size="sm" asChild>
                  <Link href="/music">Go to Music</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardContent className="p-3 divide-y divide-border">
                {tracks
                  .filter((t) => !q || t.title.toLowerCase().includes(q))
                  .map((track) => (
                    <div key={track.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Artwork
                          src={track.artworkUrl}
                          alt={track.title}
                          kind={track.sourceType === 'podcast' ? 'podcast' : 'audio'}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium">{track.title}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {track.artist || 'Local Audio'} · {track.sourceType}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="xs"
                        onClick={() => void audioPlaybackService.playTrack(track, tracks)}
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>{t.music.play}</span>
                      </Button>
                    </div>
                  ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="files">
          {files.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title="No completed OPFS files"
              description="Completed downloads stored inside the app appear here for playback or export."
              action={
                <Button size="sm" asChild>
                  <Link href="/downloads">Open Downloads</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardContent className="p-3 divide-y divide-border">
                {files
                  .filter((f) => !q || f.outputName.toLowerCase().includes(q))
                  .map((file) => (
                    <div key={file.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium">{file.outputName}</p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatBytes(file.bytesDownloaded)} · {formatRelativeDate(file.updatedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge
                          label={file.exportedToDevice ? t.downloads.savedToDevice : t.downloads.storedInApp}
                          tone={file.exportedToDevice ? 'neutral' : 'success'}
                        />
                        {shouldCreateAudioTrack(file) && file.opfsKey && (
                          <Button
                            size="xs"
                            onClick={async () => {
                              const track = await ensureAudioTrack(file);
                              if (track) void audioPlaybackService.playTrack(track, tracks);
                            }}
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>{t.music.play}</span>
                          </Button>
                        )}
                        {file.opfsKey &&
                          !isAudioDownload(file) &&
                          (file.outputMimeType?.startsWith('video/') ||
                            /\.(mp4|webm|mov|m4v|mkv|ts)$/i.test(file.outputName)) && (
                            <Button
                              size="xs"
                              onClick={() =>
                                setVideoTarget({
                                  title: file.sourceTitle || file.outputName,
                                  opfsKey: file.opfsKey,
                                  isHls: false,
                                  mimeType: file.outputMimeType,
                                })
                              }
                            >
                              <Film className="h-3 w-3" aria-hidden="true" />
                              <span>{t.video.playVideo}</span>
                            </Button>
                          )}
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            const res = await exportDownloadToDevice(file.id);
                            if (res !== 'not-found') {
                              toast.success('Exported to device');
                              await loadAll();
                            }
                          }}
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          <span>Save</span>
                        </Button>
                      </div>
                    </div>
                  ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="playlists">
          {playlists.length === 0 ? (
            <EmptyState
              icon={ListMusic}
              title="No playlists created"
              description="Create playlists from the Music page to organize your local audio."
              action={
                <Button size="sm" asChild>
                  <Link href="/music">Create in Music</Link>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {playlists.map((pl) => (
                <Card key={pl.id} className="p-4 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{pl.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Updated {formatRelativeDate(pl.updatedAt)}
                    </p>
                  </div>
                  <IconButton
                    icon={Trash2}
                    label={`Delete playlist ${pl.name}`}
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
              title="No listening history yet"
              description="Tracks you play in Music or Podcasts will appear here."
            />
          ) : (
            <Card>
              <CardContent className="p-3 divide-y divide-border">
                {history.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">{item.title}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {item.artist || 'Audio'} · {formatRelativeDate(item.playedAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="youtube">
          {bookmarks.length === 0 ? (
            <EmptyState
              icon={Bookmark}
              title="No saved YouTube watch links"
              description="Save videos from the YouTube watch page to revisit them in the official player."
              action={
                <Button size="sm" asChild>
                  <Link href="/youtube">Browse YouTube</Link>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {bookmarks.map((bm) => (
                <Card key={bm.id} className="overflow-hidden">
                  <Link href={`/youtube/watch/${encodeURIComponent(bm.videoId)}`}>
                    <Artwork
                      src={bm.thumbnailUrl}
                      alt={bm.title}
                      kind="youtube"
                      aspectRatio="video"
                      size="full"
                      className="rounded-none border-0 border-b border-border"
                    />
                  </Link>
                  <div className="p-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/youtube/watch/${encodeURIComponent(bm.videoId)}`}
                        className="line-clamp-2 text-[13px] font-medium hover:text-primary"
                      >
                        {bm.title}
                      </Link>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Saved link · Official player only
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
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <StandaloneVideoModal target={videoTarget} onClose={() => setVideoTarget(null)} />
    </div>
  );
}
