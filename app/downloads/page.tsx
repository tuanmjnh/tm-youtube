'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  HardDriveDownload,
  Info,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Search,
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
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { EmptyState } from '@/components/shared/empty-state';
import { IconButton } from '@/components/shared/icon-button';
import { JobStatusBadge, StatusBadge } from '@/components/shared/status-badge';
import { useIsMobile } from '@/hooks/use-mobile';
import { formatBytes, formatDuration, formatRelativeDate, formatSpeed } from '@/lib/formatters';
import { db, type DownloadJobRecord } from '@/storage/db/mediaDb';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import type { MediaFormatDescriptor, MediaSourceDescriptor } from '@/modules/downloader/domain/types';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import {
  cancelDownload,
  createDownloadJob,
  deleteDownloadFileAndRecord,
  exportDownloadToDevice,
  getActiveMetrics,
  getDownloadJobCapabilities,
  ensureAudioTrack,
  isAudioDownload,
  pauseDownload,
  retryDownload,
  setWakeLockPreference,
  shouldCreateAudioTrack,
  startDownload,
  subscribeTransferUpdates,
} from '@/modules/downloader/transfer/transferManager';
import {
  detectRuntimeCapabilities,
  evaluateTranscodeGuardrail,
  type RuntimeCapabilities,
} from '@/modules/downloader/workers/extractorCapabilities';
import { useT } from '@/stores/preferences-store';

function DownloadsPageInner() {
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();
  const { t } = useT();

  const [urlInput, setUrlInput] = React.useState(searchParams.get('url') ?? '');
  const [inspecting, setInspecting] = React.useState(false);
  const [descriptor, setDescriptor] = React.useState<MediaSourceDescriptor | null>(null);
  const [selectedFormatId, setSelectedFormatId] = React.useState<string>('');
  const [jobs, setJobs] = React.useState<DownloadJobRecord[]>([]);
  const [detailJob, setDetailJob] = React.useState<DownloadJobRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DownloadJobRecord | null>(null);
  const [wakeLockEnabled, setWakeLockEnabled] = React.useState(false);
  const [runtimeCaps, setRuntimeCaps] = React.useState<RuntimeCapabilities | null>(null);
  const [, setTick] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) setRuntimeCaps(detectRuntimeCapabilities());
    });
    return () => {
      active = false;
    };
  }, []);

  const loadJobs = React.useCallback(async () => {
    const list = await db.downloadJobs.orderBy('createdAt').reverse().toArray();
    setJobs(list);
    setTick((t) => t + 1);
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

  const handleInspect = React.useCallback(async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setInspecting(true);
    const controller = new AbortController();
    try {
      const result = await inspectMediaSource(trimmed, controller.signal);
      setDescriptor(result);
      if (result.formats.length > 0) {
        setSelectedFormatId(result.formats[0].id);
      } else {
        setSelectedFormatId('');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Inspection failed');
    } finally {
      setInspecting(false);
    }
  }, []);

  React.useEffect(() => {
    const paramUrl = searchParams.get('url');
    if (!paramUrl) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setUrlInput(paramUrl);
    });
    const controller = new AbortController();
    inspectMediaSource(paramUrl, controller.signal)
      .then((result) => {
        if (!active) return;
        setUrlInput(paramUrl);
        setDescriptor(result);
        setSelectedFormatId(result.formats[0]?.id ?? '');
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [searchParams]);

  const handleQueueDownload = async () => {
    if (!descriptor) return;
    const format: MediaFormatDescriptor | undefined =
      descriptor.formats.find((f) => f.id === selectedFormatId) ?? descriptor.formats[0];
    if (!format) {
      toast.error('Select a valid format first.');
      return;
    }

    try {
      const job = await createDownloadJob(descriptor, format);
      await startDownload(job.id, format.segmentUrls);
      toast.success(`Queued "${job.sourceTitle}" for OPFS transfer`);
      setDescriptor(null);
      setUrlInput('');
      await loadJobs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start download');
    }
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

  const activeCount = jobs.filter((j) => j.status === 'downloading' || j.status === 'merging').length;
  const queuedCount = jobs.filter((j) => j.status === 'queued' || j.status === 'paused').length;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const attentionCount = jobs.filter((j) => j.status === 'failed').length;

  const selectedFormat = descriptor
    ? descriptor.formats.find((f) => f.id === selectedFormatId) ?? descriptor.formats[0]
    : undefined;
  const sizeGuardrail =
    runtimeCaps && selectedFormat?.fileSizeBytes
      ? evaluateTranscodeGuardrail({
          sourceUrl: descriptor?.canonicalUrl,
          estimatedBytes: selectedFormat.fileSizeBytes,
          capabilities: runtimeCaps,
        })
      : null;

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

      {/* Inspect Source Form */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{t.downloads.inspectTitle}</CardTitle>
          <CardDescription>{t.downloads.inspectDesc}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleInspect(urlInput);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t.downloads.urlPlaceholder}
                aria-label={t.downloads.inspectTitle}
                className="pl-8"
              />
            </div>
            <Button type="submit" disabled={inspecting}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{inspecting ? t.downloads.inspectingBtn : t.downloads.inspectBtn}</span>
            </Button>
          </form>

          {descriptor && (
            <div className="rounded-[10px] border border-border bg-muted/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{descriptor.title}</p>
                  <p className="text-xs text-muted-foreground">
                    Provider: {descriptor.providerId}
                    {descriptor.engine === 'client'
                      ? ' (in this browser)'
                      : descriptor.engine === 'server'
                        ? ' (server)'
                        : ''}{' '}
                    · Transport: {descriptor.transport}
                  </p>
                </div>
                <StatusBadge
                  label={descriptor.policy.code}
                  tone={
                    descriptor.policy.status === 'allowed'
                      ? 'success'
                      : descriptor.policy.status === 'blocked'
                        ? 'danger'
                        : 'warning'
                  }
                  icon={
                    descriptor.policy.status === 'allowed' ? (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    ) : descriptor.policy.status === 'blocked' ? (
                      <Ban className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    )
                  }
                />
              </div>

              {descriptor.policy.reasonMessage && (
                <p className="text-xs text-muted-foreground">{descriptor.policy.reasonMessage}</p>
              )}

              {descriptor.warnings && descriptor.warnings.length > 0 && (
                <div className="space-y-1 text-xs text-warning">
                  {descriptor.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}

              {sizeGuardrail && !sizeGuardrail.allowed && sizeGuardrail.maxAllowedMb > 0 && (
                <div className="flex items-start gap-2 rounded-[6px] border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs text-warning">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {t.downloads.largeFileNotice} ({sizeGuardrail.maxAllowedMb} MB)
                  </span>
                </div>
              )}

              {descriptor.capabilities.canDownload && descriptor.formats.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-border">
                  <div className="flex flex-wrap gap-1.5">
                    {descriptor.formats.map((fmt) => (
                      <Button
                        key={fmt.id}
                        size="xs"
                        variant={selectedFormatId === fmt.id ? 'default' : 'outline'}
                        onClick={() => setSelectedFormatId(fmt.id)}
                      >
                        <span>{fmt.label}</span>
                        {fmt.fileSizeBytes && (
                          <span className="font-mono opacity-80">
                            ({formatBytes(fmt.fileSizeBytes)})
                          </span>
                        )}
                      </Button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {descriptor.capabilities.canPlay &&
                      descriptor.mediaType !== 'audio' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const selectedFmt =
                              descriptor.formats.find((f) => f.id === selectedFormatId) ??
                              descriptor.formats[0];
                            const src = selectedFmt?.directUrl || descriptor.canonicalUrl;
                            void playerCoordinator.selectSource(
                              {
                                kind: 'video',
                                id: `dl_vid_${descriptor.id || src}`,
                                target: {
                                  title: descriptor.title,
                                  src,
                                  isHls: descriptor.transport === 'hls',
                                  mimeType: selectedFmt?.mimeType,
                                },
                              },
                              { autoplay: true, origin: 'user-action' }
                            );
                          }}
                        >
                          <Film className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.video.playVideo}</span>
                        </Button>
                      )}
                    <Button size="sm" onClick={() => void handleQueueDownload()}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.downloads.startOpfsDownload}</span>
                    </Button>
                  </div>
                </div>
              )}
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
                              <Film className="h-3 w-3" aria-hidden="true" />
                              <span>{t.video.playVideo}</span>
                            </Button>
                          )}
                        {job.status === 'completed' && job.opfsKey && shouldCreateAudioTrack(job) && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              void ensureAudioTrack(job).then((track) => {
                                if (track) void playerCoordinator.selectTrack(track, [track]);
                              });
                            }}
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
