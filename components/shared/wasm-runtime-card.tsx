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

export function WasmRuntimeCard() {
  const { t } = useT();
  const pr = t.providersRuntime;
  const [snapshot, setSnapshot] = React.useState<RuntimeStatusSnapshot>(() =>
    runtimeManager.getSnapshot()
  );
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);

  React.useEffect(() => {
    const unsubscribe = runtimeManager.subscribe(setSnapshot);
    void runtimeManager.initialize();
    return unsubscribe;
  }, []);

  const isBusy =
    snapshot.cacheState === 'checking' ||
    snapshot.cacheState === 'downloading' ||
    snapshot.cacheState === 'verifying';
  const isDownloadingOrVerifying =
    snapshot.cacheState === 'downloading' || snapshot.cacheState === 'verifying';

  const badge = cacheStateBadgeProps(snapshot.cacheState, pr);

  const engineLabel =
    snapshot.engineState === 'ready'
      ? pr.clientEngineReady
      : snapshot.engineState === 'loading'
        ? pr.clientEngineLoading
        : snapshot.engineState === 'failed'
          ? pr.clientEngineFailed
          : snapshot.engineState === 'idle'
            ? pr.clientEngineIdle
            : pr.clientEngineUnsupported;

  const engineTone =
    snapshot.engineState === 'ready'
      ? 'success'
      : snapshot.engineState === 'failed'
        ? 'danger'
        : 'neutral';

  const progressPct =
    snapshot.progress && snapshot.progress.bytesTotal > 0
      ? Math.min(
          100,
          Math.round((snapshot.progress.bytesLoaded / snapshot.progress.bytesTotal) * 100)
        )
      : undefined;

  const handleCopyDiagnostics = async () => {
    const report = JSON.stringify(runtimeManager.getDiagnosticsReport(), null, 2);
    try {
      await navigator.clipboard.writeText(report);
      toast.success(pr.diagnosticsCopied);
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>{pr.managerTitle}</span>
            </CardTitle>
            <CardDescription>{pr.managerDesc}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                {snapshot.manifest
                  ? `v${snapshot.manifest.runtimeVersion} (m${snapshot.manifest.manifestVersion})`
                  : '—'}
              </p>
              {snapshot.manifest && (
                <p className="font-mono text-[11px] text-muted-foreground">
                  Pyodide {snapshot.manifest.pyodideVersion} · FFmpeg {snapshot.manifest.ffmpegCoreVersion}
                </p>
              )}
            </div>

            <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
              <p className="text-muted-foreground">{pr.assetsValidLabel}</p>
              <p className="font-mono font-semibold text-foreground tabular-nums">
                {snapshot.totalRequiredCount > 0
                  ? `${snapshot.validRequiredCount} / ${snapshot.totalRequiredCount}`
                  : '—'}
              </p>
              {snapshot.lastPreparedAt && (
                <p className="text-[11px] text-muted-foreground">
                  {pr.lastPreparedLabel}: {formatRelativeDate(snapshot.lastPreparedAt)}
                </p>
              )}
            </div>

            <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
              <p className="text-muted-foreground">{pr.storageUsedLabel}</p>
              <p className="font-mono font-semibold text-foreground tabular-nums">
                {formatBytes(snapshot.totalCachedBytes)}
              </p>
              {snapshot.estimatedTotalBytes > 0 && (
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  est. ~{formatBytes(snapshot.estimatedTotalBytes)}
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
          {isDownloadingOrVerifying && snapshot.progress && (
            <div className="rounded-[8px] border border-border bg-muted/30 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">
                  {snapshot.progress.phase === 'downloading'
                    ? pr.downloadingPhase
                    : pr.verifyingPhase}
                  {snapshot.progress.currentAssetId
                    ? ` (${snapshot.progress.currentAssetId})`
                    : ''}
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {snapshot.progress.completedAssets}/{snapshot.progress.totalAssets} ·{' '}
                  {formatBytes(snapshot.progress.bytesLoaded)} /{' '}
                  {formatBytes(snapshot.progress.bytesTotal)}
                </span>
              </div>
              <Progress value={progressPct} indeterminate={progressPct === undefined} />
            </div>
          )}

          {/* Error Banner */}
          {snapshot.lastError && (
            <div className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-mono font-semibold">{snapshot.lastError.code}</p>
                <p>{snapshot.lastError.message}</p>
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
            ) : snapshot.cacheState === 'outdated' ? (
              <Button
                size="sm"
                disabled={isBusy}
                onClick={() => void runtimeManager.updateRuntime()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.updateBtn}</span>
              </Button>
            ) : snapshot.cacheState === 'repair-needed' ? (
              <Button
                size="sm"
                disabled={isBusy}
                onClick={() => void runtimeManager.repairCache()}
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.repairBtn}</span>
              </Button>
            ) : snapshot.cacheState === 'failed' ? (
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
                disabled={isBusy || snapshot.cacheState === 'unsupported' || snapshot.cacheState === 'ready'}
                onClick={() => void runtimeManager.prepare()}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pr.prepareBtn}</span>
              </Button>
            )}

            <Button
              size="sm"
              variant="outline"
              disabled={isBusy || snapshot.cacheState === 'unsupported'}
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
                snapshot.cacheState === 'not-prepared' ||
                snapshot.cacheState === 'unsupported'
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
              checked={snapshot.autoPrepare}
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
