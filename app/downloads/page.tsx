'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Download,
  ExternalLink,
  Film,
  HardDriveDownload,
  Headphones,
  Info,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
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
import { db, type DownloadJobRecord, type TrackRecord } from '@/storage/db/mediaDb';
import { playerCoordinator } from '@/modules/player/controller/playerCoordinator';
import {
  DOWNLOAD_FORMAT_CHOICES,
  findFormatChoice,
  pickFormatForChoice,
  type DownloadFormatChoice,
} from '@/modules/downloader/formatSelection';
import { inspectMediaSource } from '@/modules/downloader/providers/providerRegistry';
import {
  describeDownloadMethod,
  describeJobDiagnostics,
} from '@/modules/downloader/domain/jobDiagnostics';
import {
  getDownloadNetworkMode,
  setDownloadNetworkMode,
  subscribeDownloadNetworkMode,
  type DownloadNetworkMode,
} from '@/modules/downloader/policies/networkMode';
import {
  isNativeDirectMediaUrl,
  queueNativeDownload,
} from '@/modules/downloader/transfer/nativeMediaDownload';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import type { PlatformCapabilities } from '@/modules/platform/platformTypes';
import {
  cancelDownload,
  clearFailedOrCanceledDownloads,
  createDownloadJob,
  deleteDownloadFileAndRecord,
  ensureAudioTrack,
  exportDownloadToDevice,
  getActiveMetrics,
  getDownloadJobCapabilities,
  getMaxConcurrentDownloads,
  isAudioDownload,
  parseBatchUrls,
  pauseAllDownloads,
  pauseDownload,
  resumeAllDownloads,
  retryDownload,
  retryFailedDownloads,
  setMaxConcurrentDownloads,
  setWakeLockPreference,
  shouldCreateAudioTrack,
  startDownload,
  subscribeTransferUpdates,
} from '@/modules/downloader/transfer/transferManager';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

type BatchItemStatus = 'pending' | 'inspecting' | 'queued' | 'error';
type QueueFilter = 'all' | 'active' | 'queued' | 'completed' | 'failed';

interface BatchItem {
  url: string;
  status: BatchItemStatus;
  message?: string;
}

function clampConcurrency(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(10, Math.max(1, Math.floor(value)));
}

function buildAudioTrackFromVideoJob(job: DownloadJobRecord): TrackRecord {
  return {
    id: `trk_vid_audio_${job.id}`,
    title: job.sourceTitle || job.outputName,
    artist: job.creator || 'Local Video',
    artworkUrl: job.thumbnailUrl,
    durationSeconds: job.durationSeconds,
    mimeType: (job.outputMimeType || 'audio/mp4').replace(/^video\//, 'audio/'),
    sourceType: 'opfs-file',
    sourceProviderId: job.providerId,
    opfsKey: job.opfsKey,
    fileSizeBytes: job.bytesDownloaded,
    rights: 'user-owned',
    createdAt: job.createdAt,
  };
}

function DownloadsPageInner() {
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();
  const { t, locale } = useT();
  const openVideoModal = useUiStore((s) => s.openVideoModal);
  const setFullPlayerOpen = useUiStore((s) => s.setFullPlayerOpen);

  const paramUrl = searchParams.get('url') ?? '';
  const [prevParamUrl, setPrevParamUrl] = React.useState(paramUrl);
  const [urlInput, setUrlInput] = React.useState(paramUrl);
  if (paramUrl !== prevParamUrl) {
    setPrevParamUrl(paramUrl);
    if (paramUrl) {
      setUrlInput((prev) => prev || paramUrl);
    }
  }

  const concurrency = React.useSyncExternalStore(
    subscribeTransferUpdates,
    getMaxConcurrentDownloads,
    () => 1
  );

  const caps = React.useSyncExternalStore(
    (cb) => androidNativeBridge.subscribeCapabilities(() => cb()),
    () => androidNativeBridge.getCapabilities(),
    (): PlatformCapabilities | null => null
  );
  const nativeDownloadsReady = caps?.platform === 'android-native';

  const networkMode = React.useSyncExternalStore(
    subscribeDownloadNetworkMode,
    getDownloadNetworkMode,
    (): DownloadNetworkMode => 'client-only'
  );

  const methodLabel = React.useCallback(
    (job: Pick<DownloadJobRecord, 'providerId' | 'engine'>) => {
      switch (describeDownloadMethod(job)) {
        case 'android-native':
          return t.downloads.methodAndroidNative;
        case 'client-extractor':
          return t.downloads.methodClientExtractor;
        case 'server-assisted':
          return t.downloads.methodServerAssisted;
        default:
          return t.downloads.methodDirectBrowser;
      }
    },
    [t]
  );

  const statusText = React.useCallback(
    (status: string) => {
      const map: Record<string, string> = {
        completed: t.downloads.storedInApp,
        downloading: t.downloads.statusDownloading,
        merging: t.downloads.statusMerging,
        inspecting: t.downloads.statusInspecting,
        paused: t.downloads.statusPaused,
        queued: t.downloads.statusQueued,
        ready: t.downloads.statusQueued,
        failed: t.downloads.statusFailed,
        canceled: t.downloads.statusCanceled,
        blocked: t.downloads.statusBlocked,
      };
      return map[status] ?? status;
    },
    [t]
  );

  const nativeErrorText = React.useCallback(
    (code?: string) => {
      switch (code) {
        case 'NEEDS_HTTPS':
          return t.downloads.nativeHttpsOnly;
        case 'HTTP_ERROR':
          return t.downloads.nativeHttpError;
        case 'NOT_MEDIA':
          return t.downloads.nativeNotMedia;
        case 'POLICY_BLOCKED':
          return t.downloads.nativeBlockedHost;
        default:
          return t.downloads.nativeStartFailed;
      }
    },
    [t]
  );

  const [formatChoice, setFormatChoice] = React.useState<DownloadFormatChoice>('best-video');
  const [busy, setBusy] = React.useState(false);
  const [batch, setBatch] = React.useState<BatchItem[]>([]);
  const [jobs, setJobs] = React.useState<DownloadJobRecord[]>([]);
  const [queueFilter, setQueueFilter] = React.useState<QueueFilter>('all');
  const [detailJob, setDetailJob] = React.useState<DownloadJobRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DownloadJobRecord | null>(null);
  const [wakeLockEnabled, setWakeLockEnabled] = React.useState(false);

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

  const parsedUrls = React.useMemo(() => parseBatchUrls(urlInput), [urlInput]);

  const handleConcurrencyChange = (next: number) => {
    setMaxConcurrentDownloads(clampConcurrency(next));
  };

  const handleQueueAll = async () => {
    const urls = parseBatchUrls(urlInput);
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
          // The Android shell can copy a direct media file itself; the WebView cannot.
          if (nativeDownloadsReady && isNativeDirectMediaUrl(url)) {
            const native = await queueNativeDownload(url);
            if (native.ok) {
              queued += 1;
              update(index, { status: 'queued', message: native.title });
            } else {
              failed += 1;
              update(index, { status: 'error', message: nativeErrorText(native.errorCode) });
            }
            continue;
          }
          const descriptor = await inspectMediaSource(url, controller.signal);
          if (!descriptor.capabilities.canDownload) {
            throw new Error(descriptor.policy.reasonMessage || 'Source does not permit downloading.');
          }
          const format = pickFormatForChoice(descriptor.formats, formatChoice);
          if (!format) throw new Error('No downloadable format found.');
          const job = await createDownloadJob(descriptor, format);
          await startDownload(job.id);
          queued += 1;
          update(index, { status: 'queued', message: descriptor.title });
        } catch (err) {
          failed += 1;
          update(index, {
            status: 'error',
            message: err instanceof Error ? err.message : t.downloads.unableToQueue,
          });
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
    );

    setBusy(false);
    if (queued > 0) {
      toast.success(t.downloads.queueDoneToast.replace('{count}', String(queued)));
    }
    if (failed > 0) {
      toast.error(t.downloads.queueFailedToast.replace('{count}', String(failed)));
    }
    if (failed === 0) setUrlInput('');
    await loadJobs();
  };

  const handleExport = async (job: DownloadJobRecord) => {
    try {
      const result = await exportDownloadToDevice(job.id);
      if (result === 'not-found') {
        toast.error(t.downloads.exportMissingToast);
      } else {
        toast.success(
          t.downloads.exportDoneToast.replace('{name}', job.outputName)
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      toast.error(t.downloads.exportFailedToast);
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

  const handlePlayVideoAsAudio = (job: DownloadJobRecord) => {
    const audioTrack = buildAudioTrackFromVideoJob(job);
    void playerCoordinator.selectTrack(audioTrack, [audioTrack], {
      autoplay: true,
      origin: 'user-action',
    });
    setFullPlayerOpen(true);
  };

  const activeCount = jobs.filter(
    (j) => j.status === 'downloading' || j.status === 'merging' || j.status === 'inspecting'
  ).length;
  const queuedOnlyCount = jobs.filter((j) => j.status === 'queued').length;
  const pausedCount = jobs.filter((j) => j.status === 'paused').length;
  const queuedPausedCount = queuedOnlyCount + pausedCount;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const failedOrCanceledCount = jobs.filter(
    (j) => j.status === 'failed' || j.status === 'canceled'
  ).length;
  const attentionCount = jobs.filter((j) => j.status === 'failed').length;

  const filteredJobs = React.useMemo(() => {
    switch (queueFilter) {
      case 'active':
        return jobs.filter(
          (j) => j.status === 'downloading' || j.status === 'merging' || j.status === 'inspecting'
        );
      case 'queued':
        return jobs.filter((j) => j.status === 'queued' || j.status === 'paused');
      case 'completed':
        return jobs.filter((j) => j.status === 'completed');
      case 'failed':
        return jobs.filter((j) => j.status === 'failed' || j.status === 'canceled');
      default:
        return jobs;
    }
  }, [jobs, queueFilter]);

  const filterTabs: { id: QueueFilter; label: string; count: number }[] = [
    { id: 'all', label: t.downloads.filterAll, count: jobs.length },
    { id: 'active', label: t.downloads.filterActive, count: activeCount },
    { id: 'queued', label: t.downloads.filterQueued, count: queuedPausedCount },
    { id: 'completed', label: t.downloads.filterCompleted, count: completedCount },
    { id: 'failed', label: t.downloads.filterFailed, count: failedOrCanceledCount },
  ];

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

        <label className="inline-flex items-center justify-between sm:justify-start gap-2.5 self-start md:self-auto rounded-[6px] border border-border bg-card px-3 py-2 sm:py-1.5 text-xs">
          <span className="text-muted-foreground">{t.downloads.networkModeLabel}</span>
          <select
            value={networkMode}
            onChange={(e) => setDownloadNetworkMode(e.target.value as DownloadNetworkMode)}
            aria-label={t.downloads.networkModeLabel}
            className="h-6 cursor-pointer rounded-[4px] bg-transparent text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="client-only">{t.downloads.networkModeClientOnly}</option>
            <option value="server-assisted">{t.downloads.networkModeServerAssisted}</option>
          </select>
        </label>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {networkMode === 'client-only'
          ? t.downloads.networkModeClientOnlyHint
          : t.downloads.networkModeServerAssistedHint}
      </p>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{t.downloads.active}</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{activeCount}</p>
        </div>
        <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{t.downloads.queuedPaused}</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{queuedPausedCount}</p>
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

      {/* Multi-URL Batch Queue Form */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>{t.downloads.inspectTitle}</CardTitle>
              <CardDescription>{t.downloads.inspectDesc}</CardDescription>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
              <span className="font-mono tabular-nums">
                {parsedUrls.length} {t.downloads.detectedLinks}
              </span>
              {urlInput.trim().length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setUrlInput('')}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>{t.downloads.clearInput}</span>
                </Button>
              )}
            </div>
          </div>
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
              className="flex w-full resize-y rounded-[6px] border border-input bg-card px-2.5 py-2 font-mono text-[12px] sm:text-[13px] text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            />

            <div className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:gap-4">
                <div className="w-full space-y-1 sm:w-auto sm:min-w-0">
                  <label
                    htmlFor="download-format-select"
                    className="block text-[11px] font-medium text-muted-foreground"
                  >
                    {t.downloads.batchModeLabel}
                  </label>
                  <select
                    id="download-format-select"
                    value={formatChoice}
                    onChange={(e) => setFormatChoice(e.target.value as DownloadFormatChoice)}
                    className="h-8 w-full rounded-[6px] border border-input bg-card px-2 text-[13px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto sm:min-w-[13rem]"
                  >
                    {DOWNLOAD_FORMAT_CHOICES.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.id === 'best-video'
                          ? t.downloads.batchModeVideo
                          : choice.id === 'best-audio'
                            ? t.downloads.batchModeAudio
                            : choice.mode === 'video'
                              ? `Video ${choice.height}p`
                              : `Audio ${Math.round((choice.bitrate ?? 0) / 1000)} kbps`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="parallel-concurrency-input"
                    className="block text-[11px] font-medium text-muted-foreground"
                  >
                    {t.downloads.concurrencyLabel}
                  </label>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      disabled={concurrency <= 1}
                      aria-label={t.downloads.decreaseConcurrency}
                      onClick={() => handleConcurrencyChange(concurrency - 1)}
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <input
                      id="parallel-concurrency-input"
                      type="number"
                      min={1}
                      max={10}
                      step={1}
                      inputMode="numeric"
                      value={concurrency}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        if (Number.isFinite(raw) && e.target.value !== '') {
                          handleConcurrencyChange(raw);
                        }
                      }}
                      className="h-8 w-14 rounded-[6px] border border-input bg-card px-2 text-center font-mono text-[13px] font-medium tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      disabled={concurrency >= 10}
                      aria-label={t.downloads.increaseConcurrency}
                      onClick={() => handleConcurrencyChange(concurrency + 1)}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <span className="ml-1 text-[11px] text-muted-foreground">
                      {t.downloads.concurrencyHint}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-[11px] text-muted-foreground">
                  {findFormatChoice(formatChoice)?.mode === 'audio'
                    ? t.downloads.formatAudioHint
                    : t.downloads.formatVideoHint}
                </p>
                <p className="text-[11px] text-muted-foreground">{t.downloads.corsNote}</p>
              </div>

              <Button
                type="submit"
                className="w-full sm:w-auto"
                disabled={busy || parsedUrls.length === 0}
              >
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

      {/* Download Queue & Batch Management */}
      <Card>
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <CardTitle>{t.downloads.queueTitle} ({jobs.length})</CardTitle>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {t.downloads.activeSlots}: {activeCount}/{concurrency}
                </span>
              </div>
              <CardDescription>{t.downloads.queueDesc}</CardDescription>
            </div>

            {jobs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={activeCount + queuedOnlyCount === 0}
                  onClick={() => void pauseAllDownloads()}
                >
                  <Pause className="h-3 w-3" aria-hidden="true" />
                  <span>{t.downloads.pauseAll}</span>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pausedCount === 0}
                  onClick={() => void resumeAllDownloads()}
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>{t.downloads.resumeAll}</span>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={failedOrCanceledCount === 0}
                  onClick={() => void retryFailedDownloads()}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>{t.downloads.retryFailed}</span>
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={failedOrCanceledCount === 0}
                  onClick={() => void clearFailedOrCanceledDownloads()}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>{t.downloads.clearFinished}</span>
                </Button>
              </div>
            )}
          </div>

          {jobs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 rounded-[8px] border border-border bg-muted/40 p-1 w-fit max-w-full">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id)}
                  className={`rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    queueFilter === tab.id
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="ml-1 font-mono text-[11px] tabular-nums opacity-75">
                    ({tab.count})
                  </span>
                </button>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {filteredJobs.length === 0 ? (
            <EmptyState
              icon={HardDriveDownload}
              title={t.downloads.emptyTitle}
              description={t.downloads.emptyDesc}
            />
          ) : (
            <div className="divide-y divide-border">
              {filteredJobs.map((job) => {
                const caps = getDownloadJobCapabilities(job);
                const metrics = getActiveMetrics(job.id);
                const pct =
                  typeof job.progressRatio === 'number'
                    ? Math.round(job.progressRatio * 100)
                    : job.totalBytes
                      ? Math.round((job.bytesDownloaded / job.totalBytes) * 100)
                      : undefined;
                const isVideoFile =
                  job.status === 'completed' &&
                  Boolean(job.opfsKey) &&
                  !isAudioDownload(job) &&
                  (Boolean(job.outputMimeType?.startsWith('video/')) ||
                    /\.(mp4|webm|mov|m4v|mkv|ts)$/i.test(job.outputName));

                return (
                  <div key={job.id} className="py-3 space-y-2">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <p className="truncate max-w-full text-[13px] font-semibold text-foreground">
                            {job.sourceTitle}
                          </p>
                          <JobStatusBadge status={job.status} />
                          <StatusBadge label={methodLabel(job)} tone="neutral" />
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
                        {job.engine === 'native' && job.status === 'failed' && (
                          <p className="mt-1 text-xs text-destructive break-words">
                            {nativeErrorText(job.lastErrorCode)}
                          </p>
                        )}
                        {job.engine === 'native' && job.status === 'completed' && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {t.downloads.nativeSavedHint}
                          </p>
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
                        {isVideoFile && job.opfsKey && (
                          <>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                openVideoModal({
                                  title: job.sourceTitle || job.outputName,
                                  opfsKey: job.opfsKey,
                                  isHls: false,
                                  mimeType: job.outputMimeType,
                                  trackId: `trk_vid_audio_${job.id}`,
                                  artist: job.creator,
                                  durationSeconds: job.durationSeconds,
                                })
                              }
                            >
                              <Film className="h-3 w-3" aria-hidden="true" />
                              <span>{t.video.playVideo}</span>
                            </Button>
                            <IconButton
                              icon={Headphones}
                              label={t.youtube.listenAudioOnly}
                              tooltip={t.youtube.listenAudioOnly}
                              size="icon-sm"
                              variant="outline"
                              onClick={() => handlePlayVideoAsAudio(job)}
                            />
                          </>
                        )}
                        {job.status === 'completed' && job.opfsKey && shouldCreateAudioTrack(job) && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => handlePlayAudio(job)}
                          >
                            <Headphones className="h-3 w-3" aria-hidden="true" />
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
                              label={t.downloads.moreActions.replace(
                                '{name}',
                                job.sourceTitle ?? job.outputName
                              )}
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
            <DialogTitle>{t.downloads.detailTitle}</DialogTitle>
            <DialogDescription>{detailJob?.outputName}</DialogDescription>
          </DialogHeader>
          {detailJob && (
            <div className="mt-4 space-y-3 text-xs overflow-y-auto flex-1 min-h-0">
              <div className="grid grid-cols-2 gap-2 rounded-[8px] border border-border bg-muted/40 p-3">
                <div>
                  <p className="text-muted-foreground">{t.downloads.detailStatus}</p>
                  <p className="font-medium text-foreground">
                    {statusText(detailJob.status)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t.downloads.detailProvider}</p>
                  <p className="font-medium text-foreground">{detailJob.providerId}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t.downloads.detailTransferred}</p>
                  <p className="font-mono tabular-nums text-foreground">
                    {formatBytes(detailJob.bytesDownloaded)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t.downloads.detailUpdated}</p>
                  <p className="text-foreground">
                    {formatRelativeDate(detailJob.updatedAt, locale)}
                  </p>
                </div>
              </div>

              {(() => {
                const d = describeJobDiagnostics(detailJob);
                const rows: { label: string; value: string }[] = [
                  { label: t.downloads.diagnosticsSourceHost, value: d.sourceHost ?? t.downloads.diagnosticsNoValue },
                  { label: t.downloads.diagnosticsMethod, value: methodLabel(detailJob) },
                  {
                    label: t.downloads.diagnosticsResume,
                    value: d.acceptsRanges ? '206 / bytes' : t.downloads.diagnosticsNoValue,
                  },
                  {
                    label: t.downloads.diagnosticsStorage,
                    value: d.storedInOpfs ? 'OPFS' : t.downloads.diagnosticsNoValue,
                  },
                  {
                    label: t.downloads.diagnosticsErrorCode,
                    value: d.errorCode ?? t.downloads.diagnosticsNoValue,
                  },
                ];
                return (
                  <div className="space-y-1">
                    <p className="font-medium text-foreground">{t.downloads.diagnosticsTitle}</p>
                    <div className="grid grid-cols-1 gap-1.5 rounded-[8px] border border-border bg-muted/40 p-3 sm:grid-cols-2">
                      {rows.map((row) => (
                        <div key={row.label} className="flex items-baseline justify-between gap-2">
                          <span className="text-muted-foreground">{row.label}</span>
                          <span className="truncate font-mono text-[11px] text-foreground">
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-1">
                <p className="font-medium text-foreground">{t.downloads.detailSourceUrl}</p>
                <p className="break-all rounded-[6px] border border-border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
                  {detailJob.sourceUrl}
                </p>
              </div>

              {detailJob.opfsKey && (
                <div className="space-y-1">
                  <p className="font-medium text-foreground">{t.downloads.detailOpfsKey}</p>
                  <p className="break-all rounded-[6px] border border-border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
                    {detailJob.opfsKey}
                  </p>
                </div>
              )}

              {detailJob.resumeData && (
                <div className="space-y-1">
                  <p className="font-medium text-foreground">{t.downloads.detailResumeValidators}</p>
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
            <AlertDialogTitle>{t.downloads.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.downloads.deleteDesc.replace('{name}', deleteTarget?.outputName ?? '')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.downloads.deleteCancel}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={async () => {
                if (deleteTarget) {
                  await deleteDownloadFileAndRecord(deleteTarget.id, true);
                  toast.success(t.downloads.deleteDone);
                  setDeleteTarget(null);
                }
              }}
            >
              {t.downloads.deleteConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function DownloadsPage() {
  const { t } = useT();
  return (
    <React.Suspense fallback={<div className="p-4 text-xs text-muted-foreground">{t.downloads.loading}</div>}>
      <DownloadsPageInner />
    </React.Suspense>
  );
}
