'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Bookmark,
  Download,
  HardDrive,
  Headphones,
  Loader2,
  Music,
  Pause,
  Play,
  Search,
  Youtube,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Artwork } from '@/components/shared/artwork';
import { JobStatusBadge } from '@/components/shared/status-badge';
import { EmptyState } from '@/components/shared/empty-state';
import { formatBytes, formatDuration, formatRelativeDate } from '@/lib/formatters';
import { db, type DownloadJobRecord, type TrackRecord, type YouTubeBookmarkRecord } from '@/storage/db/mediaDb';
import {
  ensureAudioTrack,
  isAudioDownload,
  shouldCreateAudioTrack,
} from '@/modules/downloader/transfer/transferManager';
import { getStorageSummary, type StorageSummary } from '@/storage/opfs/opfsStorage';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import {
  isModifiedMouseEvent,
  triggerYouTubeListen,
  triggerYouTubeVideoSelection,
  warmYouTubeIframeApi,
} from '@/modules/youtube/utils/selectYouTubeVideo';
import { youtubeWatchHref } from '@/modules/youtube/utils/youtubeFormat';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { usePlayerStore } from '@/stores/player-store';
import { useT } from '@/stores/preferences-store';

export default function WorkspacePage() {
  const router = useRouter();
  const { t, locale } = useT();
  const [quickInput, setQuickInput] = React.useState('');
  const [recentTracks, setRecentTracks] = React.useState<TrackRecord[]>([]);
  const [recentJobs, setRecentJobs] = React.useState<DownloadJobRecord[]>([]);
  const [bookmarks, setBookmarks] = React.useState<YouTubeBookmarkRecord[]>([]);
  const [storage, setStorage] = React.useState<StorageSummary | null>(null);
  const [listeningId, setListeningId] = React.useState<string | null>(null);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const playerStatus = usePlayerStore((s) => s.status);
  const sourceKind = usePlayerStore((s) => s.sourceKind);
  const isAudioPlaying = sourceKind === 'audio' && (playerStatus === 'playing' || playerStatus === 'buffering');
  const displayTrackStatus = sourceKind === 'audio' ? playerStatus : 'paused';

  React.useEffect(() => {
    let mounted = true;
    async function load() {
      const [tracks, jobs, ytMarks, stor] = await Promise.all([
        db.tracks.orderBy('createdAt').reverse().limit(4).toArray(),
        db.downloadJobs.orderBy('updatedAt').reverse().limit(4).toArray(),
        db.youtubeBookmarks.orderBy('addedAt').reverse().limit(4).toArray(),
        getStorageSummary(),
      ]);
      if (!mounted) return;
      setRecentTracks(tracks);
      setRecentJobs(jobs);
      setBookmarks(ytMarks);
      setStorage(stor);
    }
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = quickInput.trim();
    if (!val) return;

    const ytTarget = parseYouTubeUrl(val);
    if (ytTarget?.videoId) {
      triggerYouTubeVideoSelection({
        videoId: ytTarget.videoId,
        title: `YouTube Video (${ytTarget.videoId})`,
        thumbnailUrl: '',
        channelTitle: 'YouTube',
      });
      router.push(youtubeWatchHref(ytTarget.videoId));
      return;
    }

    if (val.startsWith('http://') || val.startsWith('https://')) {
      router.push(`/downloads?url=${encodeURIComponent(val)}`);
      return;
    }

    router.push(`/?q=${encodeURIComponent(val)}`);
  };

  const usedPct =
    storage && storage.quotaBytes > 0
      ? Math.min((storage.usageBytes / storage.quotaBytes) * 100, 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Page Purpose + Primary Action */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            {t.home.title}
          </h1>
          <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
            {t.home.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/">
              <Youtube className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.nav.youtube}</span>
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/library">
              <Music className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.home.addAudio}</span>
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/downloads">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.home.newDownload}</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* Bento Grid: 12-col Desktop / 8-col Tablet / Single-col Mobile */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-8 lg:grid-cols-12">
        {/* Primary Launcher Zone */}
        <Card className="md:col-span-8 lg:col-span-7 glass-surface">
          <CardHeader className="pb-3">
            <CardTitle>{t.home.launcherTitle}</CardTitle>
            <CardDescription>{t.home.launcherDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleQuickSubmit} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  placeholder={t.home.launcherPlaceholder}
                  aria-label={t.home.launcherPlaceholder}
                  className="pl-8"
                />
              </div>
              <Button type="submit" size="default">
                <span>{t.home.openAction}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
              <span>{t.home.quickJump}</span>
              <Link href="/library" className="hover:text-primary transition-colors text-foreground">
                {t.home.localLibrary}
              </Link>
              <span aria-hidden="true">·</span>
              <Link href="/settings/providers" className="hover:text-primary transition-colors text-foreground">
                {t.home.providerPolicy}
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Continue Listening / Active Music Session */}
        <Card className="md:col-span-8 lg:col-span-5">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>{t.home.continueListening}</CardTitle>
              <Button size="xs" variant="ghost" asChild>
                <Link href="/library">{t.home.openMusic}</Link>
              </Button>
            </div>
            <CardDescription>{t.home.audioEngineDesc}</CardDescription>
          </CardHeader>
          <CardContent>
            {currentTrack ? (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-[8px] border border-border bg-muted/40 p-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Artwork
                    src={currentTrack.artworkUrl}
                    alt={currentTrack.title}
                    kind={currentTrack.sourceType === 'podcast' ? 'podcast' : 'audio'}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">
                      {currentTrack.title}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {currentTrack.artist || 'Local Audio'} · {displayTrackStatus}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {currentTrack.id.startsWith('trk_yt_') && (
                    <Button size="sm" variant="outline" asChild>
                      <Link
                        href={youtubeWatchHref(currentTrack.id.slice('trk_yt_'.length))}
                        onPointerEnter={warmYouTubeIframeApi}
                        onClick={(event) => {
                          if (isModifiedMouseEvent(event)) return;
                          const vid = currentTrack.id.slice('trk_yt_'.length);
                          triggerYouTubeVideoSelection({
                            videoId: vid,
                            title: currentTrack.title,
                            thumbnailUrl: currentTrack.artworkUrl ?? '',
                            channelTitle: currentTrack.artist || 'YouTube',
                          });
                        }}
                        title={t.youtube.watchWithVideo}
                        aria-label={`${t.youtube.watchWithVideo}: ${currentTrack.title}`}
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.youtube.watch}</span>
                      </Link>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => {
                      if (sourceKind === 'audio') {
                        void playerCoordinator.togglePlayback();
                      } else {
                        void playerCoordinator.selectTrack(currentTrack, undefined, {
                          resumePosition: true,
                          origin: 'user-action',
                        });
                      }
                    }}
                  >
                    {isAudioPlaying ? (
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isAudioPlaying ? t.home.pause : t.home.resume}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-[8px] border border-dashed border-border p-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-foreground">{t.home.noActiveTrack}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {t.home.noActiveTrackDesc}
                  </p>
                </div>
                <Button size="xs" variant="secondary" asChild>
                  <Link href="/library">{t.home.browse}</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Local Tracks */}
        <Card className="md:col-span-4 lg:col-span-4">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle>{t.home.recentAudio}</CardTitle>
              <Button size="xs" variant="ghost" asChild>
                <Link href="/library">{t.home.viewAll}</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {recentTracks.length === 0 ? (
              <EmptyState
                icon={Music}
                title={t.home.noTracksYet}
                description={t.home.noTracksYetDesc}
                action={
                  <Button size="xs" variant="outline" asChild>
                    <Link href="/library">{t.home.importAudio}</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {recentTracks.map((track) => (
                  <div key={track.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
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
                          {track.artist || track.sourceType}
                          {track.durationSeconds ? ` · ${formatDuration(track.durationSeconds)}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {track.id.startsWith('trk_yt_') && (
                        <Button size="xs" variant="ghost" asChild>
                          <Link
                            href={youtubeWatchHref(track.id.slice('trk_yt_'.length))}
                            onPointerEnter={warmYouTubeIframeApi}
                            onClick={(event) => {
                              if (isModifiedMouseEvent(event)) return;
                              const vid = track.id.slice('trk_yt_'.length);
                              triggerYouTubeVideoSelection({
                                videoId: vid,
                                title: track.title,
                                thumbnailUrl: track.artworkUrl ?? '',
                                channelTitle: track.artist || 'YouTube',
                              });
                            }}
                            title={t.youtube.watchWithVideo}
                            aria-label={`${t.youtube.watchWithVideo}: ${track.title}`}
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="ghost"
                        title={t.youtube.listenAudioOnly}
                        aria-label={`${t.youtube.listenAudioOnly}: ${track.title}`}
                        onClick={() =>
                          void playerCoordinator.selectTrack(track, recentTracks, {
                            autoplay: true,
                            origin: 'user-action',
                          })
                        }
                      >
                        <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Downloads */}
        <Card className="md:col-span-4 lg:col-span-4">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle>{t.home.recentDownloads}</CardTitle>
              <Button size="xs" variant="ghost" asChild>
                <Link href="/downloads">{t.home.queue}</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {recentJobs.length === 0 ? (
              <EmptyState
                icon={Download}
                title={t.home.noDownloadsYet}
                description={t.home.noDownloadsYetDesc}
                action={
                  <Button size="xs" variant="outline" asChild>
                    <Link href="/downloads">{t.home.inspectUrl}</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {recentJobs.map((job) => {
                  const isVideo =
                    !isAudioDownload(job) &&
                    (job.outputMimeType?.startsWith('video/') ||
                      /\.(mp4|webm|mov|m4v|mkv|ts)$/i.test(job.outputName));
                  const isPlayable =
                    job.status === 'completed' &&
                    Boolean(job.opfsKey) &&
                    (isVideo || shouldCreateAudioTrack(job));
                  return (
                    <div
                      key={job.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <Link href="/downloads" className="min-w-0 flex-1 hover:text-primary">
                        <p className="truncate text-[13px] font-medium">{job.sourceTitle}</p>
                        <p className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatBytes(job.bytesDownloaded)}
                          {job.totalBytes ? ` / ${formatBytes(job.totalBytes)}` : ''}
                          {' · '}
                          {formatRelativeDate(job.updatedAt, locale)}
                        </p>
                      </Link>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <JobStatusBadge status={job.status} />
                        {isPlayable &&
                          (isVideo ? (
                            <Button
                              size="xs"
                              variant="ghost"
                              aria-label={`Play ${job.sourceTitle}`}
                              onClick={() =>
                                void playerCoordinator.selectSource(
                                  {
                                    kind: 'video',
                                    id: `opfs_vid_${job.id}`,
                                    target: {
                                      title: job.sourceTitle,
                                      opfsKey: job.opfsKey,
                                      isHls: false,
                                      mimeType: job.outputMimeType,
                                    },
                                  },
                                  { autoplay: true, origin: 'user-action' }
                                )
                              }
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : (
                            <Button
                              size="xs"
                              variant="ghost"
                              aria-label={`Play ${job.sourceTitle}`}
                              onClick={() => {
                                void ensureAudioTrack(job).then((track) => {
                                  if (track) void playerCoordinator.selectTrack(track, [track]);
                                });
                              }}
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Storage & YouTube Shortcuts */}
        <Card className="md:col-span-8 lg:col-span-4">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle>{t.home.storageAndBookmarks}</CardTitle>
              <Button size="xs" variant="ghost" asChild>
                <Link href="/settings/storage">{t.home.manage}</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.home.browserQuota}</span>
                </span>
                <span className="font-mono tabular-nums text-foreground">
                  {storage ? formatBytes(storage.usageBytes) : '--'}
                </span>
              </div>
              <Progress value={usedPct} />
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {t.home.opfsMedia}: {storage ? formatBytes(storage.opfsTotalBytes) : '--'} ·{' '}
                {storage?.persisted ? t.home.persistent : t.home.standard}
              </p>
            </div>

            <div className="border-t border-border pt-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Bookmark className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{t.home.youtubeLinks}</span>
              </p>
              {bookmarks.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  {t.home.noYoutubeLinks}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {bookmarks.map((bm) => {
                    const ytItem = {
                      videoId: bm.videoId,
                      title: bm.title,
                      channelId: bm.channelId ?? '',
                      channelTitle: bm.channelTitle ?? 'YouTube',
                      thumbnailUrl: bm.thumbnailUrl ?? '',
                      durationLabel: bm.durationLabel,
                      metadataFetchedAt: bm.metadataFetchedAt ?? 0,
                    };
                    const href = youtubeWatchHref(bm.videoId);
                    return (
                      <div key={bm.id} className="flex items-center gap-1">
                        <Link
                          href={href}
                          onPointerEnter={warmYouTubeIframeApi}
                          onClick={(event) => {
                            if (isModifiedMouseEvent(event)) return;
                            triggerYouTubeVideoSelection(ytItem);
                          }}
                          className="block min-w-0 flex-1 truncate rounded-[6px] px-2 py-1 text-xs text-foreground hover:bg-accent transition-colors"
                        >
                          {bm.title}
                        </Link>
                        <Button size="xs" variant="ghost" asChild>
                          <Link
                            href={href}
                            onPointerEnter={warmYouTubeIframeApi}
                            onClick={(event) => {
                              if (isModifiedMouseEvent(event)) return;
                              triggerYouTubeVideoSelection(ytItem);
                            }}
                            title={t.youtube.watchWithVideo}
                            aria-label={`${t.youtube.watchWithVideo}: ${bm.title}`}
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={listeningId === bm.id}
                          title={t.youtube.listenAudioOnly}
                          aria-label={`${t.youtube.listenAudioOnly}: ${bm.title}`}
                          onClick={() => {
                            if (listeningId) return;
                            setListeningId(bm.id);
                            void triggerYouTubeListen(ytItem, {
                              preparing: t.youtube.listenPreparing,
                              downloading: t.youtube.listenDownloading,
                              error: t.youtube.listenError,
                            }).finally(() => setListeningId(null));
                          }}
                        >
                          {listeningId === bm.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <Headphones className="h-3 w-3" aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
