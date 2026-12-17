'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wrench,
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
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { StatusBadge } from '@/components/shared/status-badge';
import { formatBytes, formatRelativeDate } from '@/lib/formatters';
import {
  runtimeManager,
  type RuntimeCacheState,
  type RuntimeStatusSnapshot,
} from '@/modules/downloader/runtime/runtimeManager';
import { useT } from '@/stores/preferences-store';

function cacheStateBadgeProps(
  state: RuntimeCacheState,
  pr: ReturnType<typeof useT>['t']['providersRuntime']
): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  icon: React.ReactNode;
} {
  switch (state) {
    case 'ready':
      return {
        label: pr.stateReady,
        tone: 'success',
        icon: <CheckCircle2 className="h-3 w-3" aria-hidden="true" />,
      };
    case 'downloading':
      return {
        label: pr.stateDownloading,
        tone: 'neutral',
        icon: <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />,
      };
    case 'verifying':
    case 'checking':
      return {
        label: state === 'verifying' ? pr.stateVerifying : pr.stateChecking,
        tone: 'neutral',
        icon: <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />,
      };
    case 'partial':
      return {
        label: pr.statePartial,
        tone: 'warning',
        icon: <AlertTriangle className="h-3 w-3" aria-hidden="true" />,
      };
    case 'outdated':
      return {
        label: pr.stateOutdated,
        tone: 'warning',
        icon: <RefreshCw className="h-3 w-3" aria-hidden="true" />,
      };
    case 'repair-needed':
      return {
        label: pr.stateRepairNeeded,
        tone: 'warning',
        icon: <Wrench className="h-3 w-3" aria-hidden="true" />,
      };
    case 'failed':
      return {
        label: pr.stateFailed,
        tone: 'danger',
        icon: <XCircle className="h-3 w-3" aria-hidden="true" />,
      };
    case 'unsupported':
      return {
        label: pr.stateUnsupported,
        tone: 'danger',
        icon: <XCircle className="h-3 w-3" aria-hidden="true" />,
      };
    case 'not-prepared':
      return {
        label: pr.stateNotPrepared,
        tone: 'neutral',
        icon: <HardDrive className="h-3 w-3" aria-hidden="true" />,
      };
    default:
      return {
        label: pr.stateUnknown,
        tone: 'neutral',
        icon: <HardDrive className="h-3 w-3" aria-hidden="true" />,
      };
  }
}

const subscribeNoop = () => () => {};

export function WasmRuntimeCard() {
  const { t, locale } = useT();
  const pr = t.providersRuntime;
  const mounted = React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const [snapshot, setSnapshot] = React.useState<RuntimeStatusSnapshot>(() =>
    runtimeManager.getSnapshot()
  );
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);

  React.useEffect(() => {
    const unsubscribe = runtimeManager.subscribe(setSnapshot);
    void runtimeManager.initialize();
    return unsubscribe;
  }, []);

  const viewSnapshot = React.useMemo<RuntimeStatusSnapshot>(
    () =>
      mounted
        ? snapshot
        : {
            cacheState: 'unknown',
            engineState: 'idle',
            manifest: null,
            activeNamespace: null,
            targetNamespace: null,
            validRequiredCount: 0,
            totalRequiredCount: 0,
            totalCachedBytes: 0,
            estimatedTotalBytes: 0,
            progress: null,
            autoPrepare: false,
            lastError: null,
            lastCheckedAt: null,
            lastPreparedAt: null,
            capabilities: null,
            assets: [],
          },
    [mounted, snapshot]
  );

  const isBusy =
    viewSnapshot.cacheState === 'checking' ||
    viewSnapshot.cacheState === 'downloading' ||
    viewSnapshot.cacheState === 'verifying';
  const isDownloadingOrVerifying =
    viewSnapshot.cacheState === 'downloading' || viewSnapshot.cacheState === 'verifying';

  const badge = cacheStateBadgeProps(viewSnapshot.cacheState, pr);

  const engineLabel =
    viewSnapshot.engineState === 'ready'
      ? pr.clientEngineReady
      : viewSnapshot.engineState === 'loading'
        ? pr.clientEngineLoading
        : viewSnapshot.engineState === 'failed'
          ? pr.clientEngineFailed
          : viewSnapshot.engineState === 'idle'
            ? pr.clientEngineIdle
            : pr.clientEngineUnsupported;

  const engineTone =
    viewSnapshot.engineState === 'ready'
      ? 'success'
      : viewSnapshot.engineState === 'failed'
        ? 'danger'
        : 'neutral';

  const progressPct =
    viewSnapshot.progress && viewSnapshot.progress.bytesTotal > 0
      ? Math.min(
          100,
          Math.round((viewSnapshot.progress.bytesLoaded / viewSnapshot.progress.bytesTotal) * 100)
        )
      : undefined;

  const handleCopyDiagnostics = async () => {
    const report = JSON.stringify(runtimeManager.getDiagnosticsReport(), null, 2);
    try {
      await navigator.clipboard.writeText(report);
      toast.success(pr.diagnosticsCopied);
    } catch {
      toast.error(t.common.clipboardUnavailable);
    }
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1 min-w-0">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span>{pr.managerTitle}</span>
            </CardTitle>
            <CardDescription>{pr.managerDesc}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full shrink-0">
            <StatusBadge label={`${pr.cacheStateLabel}: ${badge.label}`} tone={badge.tone} icon={badge.icon} />
            <StatusBadge label={`${pr.engineStateLabel}: ${engineLabel}`} tone={engineTone} />
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Metadata Grid */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
              <p className="text-muted-foreground">{pr.manifestVersionLabel}</p>
              <p className="font-mono font-semibold text-foreground tabular-nums">
                {viewSnapshot.manifest
                  ? `v${viewSnapshot.manifest.runtimeVersion} (m${viewSnapshot.manifest.manifestVersion})`
                  : '—'}
              </p>
              {viewSnapshot.manifest && (
                <p className="font-mono text-[11px] text-muted-foreground">
                  Pyodide {viewSnapshot.manifest.pyodideVersion} · FFmpeg {viewSnapshot.manifest.ffmpegCoreVersion}
                </p>
              )}
            </div>

            <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
              <p className="text-muted-foreground">{pr.assetsValidLabel}</p>
              <p className="font-mono font-semibold text-foreground tabular-nums">
                {viewSnapshot.totalRequiredCount > 0
                  ? `${viewSnapshot.validRequiredCount} / ${viewSnapshot.totalRequiredCount}`
                  : '—'}
              </p>
              {viewSnapshot.lastPreparedAt && (
                <p className="text-[11px] text-muted-foreground">
                  {pr.lastPreparedLabel}: {formatRelativeDate(viewSnapshot.lastPreparedAt, locale)}
                </p>
              )}
            </div>

            <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
              <p className="text-muted-foreground">{pr.storageUsedLabel}</p>
              <p className="font-mono font-semibold text-foreground tabular-nums">
                {formatBytes(viewSnapshot.totalCachedBytes)}
              </p>
              {viewSnapshot.estimatedTotalBytes > 0 && (
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  est. ~{formatBytes(viewSnapshot.estimatedTotalBytes)}
                </p>
              )}
            </div>

            <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
              <p className="text-muted-foreground">{pr.originStrategyLabel}</p>
              <p className="text-[12px] font-medium text-foreground leading-snug">
                {pr.originStrategyValue}
              </p>
            </div>
          </div>

          {/* Live Download / Verify Progress */}
          {isDownloadingOrVerifying && viewSnapshot.progress && (
            <div className="rounded-[8px] border border-border bg-muted/30 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">
                  {viewSnapshot.progress.phase === 'downloading'
                    ? pr.downloadingPhase
                    : pr.verifyingPhase}
                  {viewSnapshot.progress.currentAssetId
                    ? ` (${viewSnapshot.progress.currentAssetId})`
                    : ''}
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {viewSnapshot.progress.completedAssets}/{viewSnapshot.progress.totalAssets} ·{' '}
                  {formatBytes(viewSnapshot.progress.bytesLoaded)} /{' '}
                  {formatBytes(viewSnapshot.progress.bytesTotal)}
                </span>
              </div>
              <Progress value={progressPct} indeterminate={progressPct === undefined} />
            </div>
          )}

          {/* Error Banner */}
          {viewSnapshot.lastError && (
            <div className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-mono font-semibold">{viewSnapshot.lastError.code}</p>
                <p>{viewSnapshot.lastError.message}</p>
              </div>
            </div>
          )}

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {isDownloadingOrVerifying ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => runtimeManager.cancel()}
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.cancelBtn}</span>
              </Button>
            ) : viewSnapshot.cacheState === 'outdated' ? (
              <Button
                size="sm"
                disabled={isBusy}
                onClick={() => void runtimeManager.updateRuntime()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.updateBtn}</span>
              </Button>
            ) : viewSnapshot.cacheState === 'repair-needed' ? (
              <Button
                size="sm"
                disabled={isBusy}
                onClick={() => void runtimeManager.repairCache()}
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.repairBtn}</span>
              </Button>
            ) : viewSnapshot.cacheState === 'failed' ? (
              <Button
                size="sm"
                disabled={isBusy}
                onClick={() => void runtimeManager.prepare()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.retryBtn}</span>
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={isBusy || viewSnapshot.cacheState === 'unsupported' || viewSnapshot.cacheState === 'ready'}
                onClick={() => void runtimeManager.prepare()}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.prepareBtn}</span>
              </Button>
            )}

            <Button
              size="sm"
              variant="outline"
              disabled={isBusy || viewSnapshot.cacheState === 'unsupported'}
              onClick={() => void runtimeManager.checkRuntime(true)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{pr.verifyBtn}</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              disabled={
                isDownloadingOrVerifying ||
                viewSnapshot.cacheState === 'not-prepared' ||
                viewSnapshot.cacheState === 'unsupported'
              }
              onClick={() => setConfirmClearOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{pr.clearBtn}</span>
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => void handleCopyDiagnostics()}
            >
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{pr.copyDiagnosticsBtn}</span>
            </Button>
          </div>

          {/* Auto-prepare preference (Default OFF) */}
          <div className="flex items-center justify-between gap-3 rounded-[8px] border border-border bg-muted/25 px-3 py-2.5">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-foreground">{pr.autoPrepareLabel}</p>
              <p className="text-[11px] text-muted-foreground">{pr.autoPrepareDesc}</p>
            </div>
            <Switch
              checked={viewSnapshot.autoPrepare}
              aria-label={pr.autoPrepareLabel}
              onCheckedChange={(checked) => void runtimeManager.setAutoPrepare(checked)}
            />
          </div>

          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {pr.offlineScopeNote}
          </p>
        </CardContent>
      </Card>

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pr.clearConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{pr.clearConfirmDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pr.cancelAction}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                void runtimeManager.clearCache().then(() => {
                  setConfirmClearOpen(false);
                });
              }}
            >
              {pr.clearConfirmAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
