'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Download,
  ExternalLink,
  Film,
  HardDriveDownload,
  Info,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { EmptyState } from '@/components/shared/empty-state';
import { IconButton } from '@/components/shared/icon-button';
import { JobStatusBadge, StatusBadge } from '@/components/shared/status-badge';
import { useIsMobile } from '@/hooks/use-mobile';
import { formatBytes, formatDuration, formatRelativeDate, formatSpeed } from '@/lib/formatters';
import { db, type DownloadJobRecord } from '@/storage/db/mediaDb';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import { pickBestFormat, type BatchDownloadMode } from '@/modules/downloader/formatSelection';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import {
  cancelDownload,
  createDownloadJob,
  deleteDownloadFileAndRecord,
  ensureAudioTrack,
  exportDownloadToDevice,
  getActiveMetrics,
  getDownloadJobCapabilities,
  getMaxConcurrentDownloads,
  isAudioDownload,
  pauseDownload,
  retryDownload,
  setMaxConcurrentDownloads,
  setWakeLockPreference,
  shouldCreateAudioTrack,
  startDownload,
  subscribeTransferUpdates,
} from '@/modules/downloader/transfer/transferManager';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

type BatchItemStatus = 'pending' | 'inspecting' | 'queued' | 'error';

interface BatchItem {
  url: string;
  status: BatchItemStatus;
  message?: string;
}

function DownloadsPageInner() {
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();
  const { t } = useT();
  const openVideoModal = useUiStore((s) => s.openVideoModal);
  const setFullPlayerOpen = useUiStore((s) => s.setFullPlayerOpen);

  const [urlInput, setUrlInput] = React.useState(searchParams.get('url') ?? '');
  const [mode, setMode] = React.useState<BatchDownloadMode>('video');
  const [concurrency, setConcurrency] = React.useState(3);
  const [busy, setBusy] = React.useState(false);
  const [batch, setBatch] = React.useState<BatchItem[]>([]);
  const [jobs, setJobs] = React.useState<DownloadJobRecord[]>([]);
  const [detailJob, setDetailJob] = React.useState<DownloadJobRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DownloadJobRecord | null>(null);
  const [wakeLockEnabled, setWakeLockEnabled] = React.useState(false);

  React.useEffect(() => {
    setConcurrency(getMaxConcurrentDownloads());
  }, []);

  React.useEffect(() => {
    const paramUrl = searchParams.get('url');
    if (paramUrl) setUrlInput((prev) => prev || paramUrl);
  }, [searchParams]);

  const loadJobs = React.useCallback(async () => {
    const list = await db.downloadJobs.orderBy('createdAt').reverse().toArray();
    setJobs(list);
  }, []);

  React.useEffect(() => {
    let active = true;
    db.downloadJobs
      .orderBy('createdAt')
      .reverse()
      .toArray()
      .then((list) => {
        if (active) setJobs(list);
      })
      .catch(() => undefined);
    const unsub = subscribeTransferUpdates(() => {
      void loadJobs();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [loadJobs]);

  const handleQueueAll = async () => {
    const urls = Array.from(
      new Set(
        urlInput
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
      )
    );
    if (urls.length === 0) {
      toast.error(t.downloads.batchEmpty);
      return;
    }

    setBusy(true);
    setBatch(urls.map((url) => ({ url, status: 'pending' })));
    const controller = new AbortController();
    let cursor = 0;
    let queued = 0;
    let failed = 0;

    const update = (index: number, patch: Partial<BatchItem>) => {
      setBatch((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    };

    const worker = async () => {
      while (cursor < urls.length) {
        const index = cursor++;
        const url = urls[index];
        update(index, { status: 'inspecting' });
        try {
          const descriptor = await inspectMediaSource(url, controller.signal);
          if (!descriptor.capabilities.canDownload) {
            throw new Error(descriptor.policy.reasonMessage || 'Source does not permit downloading.');
          }
          const format = pickBestFormat(descriptor.formats, mode);
          if (!format) throw new Error('No downloadable format found.');
          const job = await createDownloadJob(descriptor, format);
          await startDownload(job.id);
          queued += 1;
          update(index, { status: 'queued', message: descriptor.title });
        } catch (err) {
          failed += 1;
          update(index, {
            status: 'error',
            message: err instanceof Error ? err.message : 'Unable to queue download',
          });
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
    );

    setBusy(false);
    if (queued > 0) {
      toast.success(`Queued ${queued} download${queued === 1 ? '' : 's'}`);
    }
    if (failed > 0) {
      toast.error(`${failed} link${failed === 1 ? '' : 's'} could not be queued`);
    }
    if (failed === 0) setUrlInput('');
    await loadJobs();
  };

  const handleExport = async (job: DownloadJobRecord) => {
    try {
      const result = await exportDownloadToDevice(job.id);
      if (result === 'not-found') {
        toast.error('OPFS file not found in local app storage.');
      } else {
        toast.success(`Saved "${job.outputName}" to device`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      toast.error('Unable to export file to device');
    }
  };

  const handlePlayAudio = (job: DownloadJobRecord) => {
    void ensureAudioTrack(job).then((track) => {
      if (!track) return;
      void playerCoordinator.selectTrack(track, [track], {
        autoplay: true,
        origin: 'user-action',
      });
      setFullPlayerOpen(true);
    });
  };

  const activeCount = jobs.filter((j) => j.status === 'downloading' || j.status === 'merging').length;
  const queuedCount = jobs.filter((j) => j.status === 'queued' || j.status === 'paused').length;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const attentionCount = jobs.filter((j) => j.status === 'failed').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            {t.downloads.title}
          </h1>
          <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
            {t.downloads.subtitle}
          </p>
        </div>

        <label className="inline-flex items-center justify-between sm:justify-start gap-2.5 self-start md:self-auto rounded-[6px] border border-border bg-card px-3 py-2 sm:py-1.5 text-xs cursor-pointer">
          <Switch
            checked={wakeLockEnabled}
            onCheckedChange={async (checked) => {
              const res = await setWakeLockPreference(checked);
              setWakeLockEnabled(res);
              toast.message(res ? 'Keep screen awake enabled' : 'Keep screen awake disabled');
            }}
            aria-label={t.downloads.keepAwake}
          />
          <span>{t.downloads.keepAwake}</span>
        </label>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{t.downloads.active}</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{activeCount}</p>
        </div>
        <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{t.downloads.queuedPaused}</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{queuedCount}</p>
        </div>
        <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{t.downloads.storedInApp}</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{completedCount}</p>
        </div>
        <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{t.downloads.needsAttention}</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{attentionCount}</p>
        </div>
      </div>

      {/* Multi-URL Queue Form */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{t.downloads.inspectTitle}</CardTitle>
          <CardDescription>{t.downloads.inspectDesc}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleQueueAll();
            }}
            className="space-y-3"
          >
            <textarea
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={t.downloads.urlPlaceholder}
              aria-label={t.downloads.inspectTitle}
              rows={4}
              className="flex w-full resize-y rounded-[6px] border border-input bg-card px-2.5 py-2 text-[13px] text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            />

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {t.downloads.batchModeLabel}
                  </p>
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant={mode === 'video' ? 'default' : 'outline'}
                      onClick={() => setMode('video')}
                    >
                      {t.downloads.batchModeVideo}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={mode === 'audio' ? 'default' : 'outline'}
                      onClick={() => setMode('audio')}
                    >
                      {t.downloads.batchModeAudio}
                    </Button>
                  </div>
                </div>

                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    {t.downloads.concurrencyLabel}
                  </span>
                  <select
                    value={concurrency}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setConcurrency(next);
                      setMaxConcurrentDownloads(next);
                    }}
                    className="h-8 rounded-[6px] border border-input bg-card px-2 text-[13px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <Button type="submit" disabled={busy}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy ? t.downloads.queueingBtn : t.downloads.queueAllBtn}</span>
              </Button>
            </div>
          </form>

          {batch.length > 0 && (
            <div className="space-y-1 rounded-[10px] border border-border bg-muted/40 p-3">
              {batch.map((item, index) => (
                <div key={`${item.url}-${index}`} className="flex items-start justify-between gap-3 text-xs">
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                    {item.message || item.url}
                  </span>
                  <span
                    className={
                      item.status === 'error'
                        ? 'shrink-0 text-destructive'
                        : item.status === 'queued'
                          ? 'shrink-0 text-success'
                          : 'shrink-0 text-muted-foreground'
                    }
                  >
                    {item.status === 'inspecting' ? t.downloads.inspectingBtn : item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Download Queue */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t.downloads.queueTitle} ({jobs.length})</CardTitle>
          <CardDescription>{t.downloads.queueDesc}</CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <EmptyState
              icon={HardDriveDownload}
              title={t.downloads.emptyTitle}
              description={t.downloads.emptyDesc}
            />
          ) : (
            <div className="divide-y divide-border">
              {jobs.map((job) => {
                const caps = getDownloadJobCapabilities(job);
                const metrics = getActiveMetrics(job.id);
                const pct =
                  typeof job.progressRatio === 'number'
                    ? Math.round(job.progressRatio * 100)
                    : job.totalBytes
                      ? Math.round((job.bytesDownloaded / job.totalBytes) * 100)
                      : undefined;

                return (
                  <div key={job.id} className="py-3 space-y-2">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <p className="truncate max-w-full text-[13px] font-semibold text-foreground">
                            {job.sourceTitle}
                          </p>
                          <JobStatusBadge status={job.status} />
                          {job.exportedToDevice && (
                            <StatusBadge label={t.downloads.savedToDevice} tone="neutral" />
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                          {job.outputName} · {formatBytes(job.bytesDownloaded)}
                          {job.totalBytes ? ` / ${formatBytes(job.totalBytes)}` : ''}
                          {metrics?.speedBytesPerSec ? ` · ${formatSpeed(metrics.speedBytesPerSec)}` : ''}
                          {metrics?.etaSeconds ? ` · ETA ${formatDuration(metrics.etaSeconds)}` : ''}
                        </p>
                        {job.lastErrorMessage && (
                          <p className="mt-1 text-xs text-destructive break-words">{job.lastErrorMessage}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {caps.canPause && (
                          <IconButton
                            icon={Pause}
                            label="Pause download"
                            tooltip="Pause"
                            size="icon-sm"
                            variant="outline"
                            onClick={() => void pauseDownload(job.id)}
                          />
                        )}
                        {caps.canResume && (
                          <IconButton
                            icon={job.status === 'failed' ? RotateCcw : Play}
                            label={job.status === 'failed' ? 'Retry download' : 'Resume download'}
                            tooltip={job.status === 'failed' ? 'Retry' : 'Resume'}
                            size="icon-sm"
                            variant="outline"
                            onClick={() => void retryDownload(job.id)}
                          />
                        )}
                        {job.status === 'completed' &&
                          job.opfsKey &&
                          !isAudioDownload(job) &&
                          (job.outputMimeType?.startsWith('video/') ||
                            /\.(mp4|webm|mov|m4v|mkv|ts)$/i.test(job.outputName)) && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                openVideoModal({
                                  title: job.sourceTitle || job.outputName,
                                  opfsKey: job.opfsKey,
                                  isHls: false,
                                  mimeType: job.outputMimeType,
                                })
                              }
                            >
                              <Film className="h-3 w-3" aria-hidden="true" />
                              <span>{t.video.playVideo}</span>
                            </Button>
                          )}
                        {job.status === 'completed' && job.opfsKey && shouldCreateAudioTrack(job) && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => handlePlayAudio(job)}
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>{t.music.play}</span>
                          </Button>
                        )}
                        {caps.canExport && (
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => void handleExport(job)}
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>{t.downloads.saveToDevice}</span>
                          </Button>
                        )}

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <IconButton
                              icon={MoreHorizontal}
                              label={`More actions for ${job.sourceTitle}`}
                              size="icon-sm"
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setDetailJob(job)}>
                              <Info className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t.downloads.jobDetails}</span>
                            </DropdownMenuItem>
                            {caps.canCancel && (
                              <DropdownMenuItem onClick={() => void cancelDownload(job.id)}>
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t.downloads.cancelTransfer}</span>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              destructive
                              onClick={() => setDeleteTarget(job)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t.downloads.deleteLocalFile}</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>

                    {(job.status === 'downloading' ||
                      job.status === 'paused' ||
                      job.status === 'merging') && (
                      <Progress value={pct} indeterminate={pct === undefined} />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Job Detail Sheet / Mobile Drawer */}
      <Dialog open={Boolean(detailJob)} onOpenChange={(open) => !open && setDetailJob(null)}>
        <DialogContent side={isMobile ? 'bottom' : 'right'}>
          <DialogHeader>
            <DialogTitle>Transfer Details</DialogTitle>
            <DialogDescription>{detailJob?.outputName}</DialogDescription>
          </DialogHeader>
          {detailJob && (
            <div className="mt-4 space-y-3 text-xs overflow-y-auto flex-1 min-h-0">
              <div className="grid grid-cols-2 gap-2 rounded-[8px] border border-border bg-muted/40 p-3">
                <div>
                  <p className="text-muted-foreground">Status</p>
                  <p className="font-medium text-foreground">{detailJob.status}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Provider</p>
                  <p className="font-medium text-foreground">{detailJob.providerId}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Transferred</p>
                  <p className="font-mono tabular-nums text-foreground">
                    {formatBytes(detailJob.bytesDownloaded)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Updated</p>
                  <p className="text-foreground">{formatRelativeDate(detailJob.updatedAt)}</p>
                </div>
              </div>

              <div className="space-y-1">
                <p className="font-medium text-foreground">Source URL</p>
                <p className="break-all rounded-[6px] border border-border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
                  {detailJob.sourceUrl}
                </p>
              </div>

              {detailJob.opfsKey && (
                <div className="space-y-1">
                  <p className="font-medium text-foreground">OPFS Key</p>
                  <p className="break-all rounded-[6px] border border-border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
                    {detailJob.opfsKey}
                  </p>
                </div>
              )}

              {detailJob.resumeData && (
                <div className="space-y-1">
                  <p className="font-medium text-foreground">Resume Validators</p>
                  <p className="rounded-[6px] border border-border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
                    Accept-Ranges: {String(Boolean(detailJob.resumeData.acceptsRanges))}
                    {detailJob.resumeData.etag ? ` · ETag: ${detailJob.resumeData.etag}` : ''}
                  </p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation AlertDialog */}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete local file and job record?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes “{deleteTarget?.outputName}” from OPFS app storage and clears the download entry. Files already saved to your device Downloads folder are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={async () => {
                if (deleteTarget) {
                  await deleteDownloadFileAndRecord(deleteTarget.id, true);
                  toast.success('Deleted local OPFS file');
                  setDeleteTarget(null);
                }
              }}
            >
              Delete file
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function DownloadsPage() {
  return (
    <React.Suspense fallback={<div className="p-4 text-xs text-muted-foreground">Loading downloads...</div>}>
      <DownloadsPageInner />
    </React.Suspense>
  );
}
