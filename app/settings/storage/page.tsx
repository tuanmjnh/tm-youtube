'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, HardDrive, ShieldCheck, Trash2, Upload } from 'lucide-react';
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { StatusBadge } from '@/components/shared/status-badge';
import { formatBytes, formatRelativeDate } from '@/lib/formatters';
import { db } from '@/storage/db/mediaDb';
import {
  BackupError,
  backupFileName,
  createBackup,
  parseBackup,
  restoreBackup,
  serializeBackup,
} from '@/modules/backup/backupArchive';
import { mediaDbBackupStore } from '@/modules/backup/mediaDbBackupStore';
import { clearYouTubeSearchHistory } from '@/modules/youtube/services/youtubeLibraryService';
import {
  clearAllOpfsMedia,
  clearOpfsTempFragments,
  deleteOpfsFile,
  getStorageSummary,
  requestPersistentStorage,
  type StorageSummary,
} from '@/storage/opfs/opfsStorage';
import { useT } from '@/stores/preferences-store';

export default function StorageSettingsPage() {
  const { t } = useT();
  const [summary, setSummary] = React.useState<StorageSummary | null>(null);
  const [busy, setBusy] = React.useState(false);
  const importInputRef = React.useRef<HTMLInputElement | null>(null);

  const refresh = React.useCallback(async () => {
    const s = await getStorageSummary();
    setSummary(s);
  }, []);

  React.useEffect(() => {
    let active = true;
    getStorageSummary()
      .then((s) => {
        if (active) setSummary(s);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleExport = async () => {
    setBusy(true);
    try {
      const { archive } = await createBackup(mediaDbBackupStore);
      const blob = new Blob([serializeBackup(archive)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(t.storagePage.backupExportDone);
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (file: File) => {
    setBusy(true);
    try {
      const parsed = parseBackup(await file.text());
      const report = await restoreBackup(parsed.archive, mediaDbBackupStore);
      toast.success(t.storagePage.backupImportDone.replace('{count}', String(report.written)));
      await refresh();
    } catch (error) {
      const detail = error instanceof BackupError ? error.code : 'IMPORT_FAILED';
      toast.error(`${t.storagePage.backupImportFailed} (${detail})`);
    } finally {
      setBusy(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const usedPct =
    summary && summary.quotaBytes > 0
      ? Math.min((summary.usageBytes / summary.quotaBytes) * 100, 100)
      : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <Button size="sm" variant="outline" asChild>
          <Link href="/settings">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.nav.settings}</span>
          </Link>
        </Button>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">{t.settings.storageTitle}</h1>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <CardTitle>{t.storagePage.estimatedTitle}</CardTitle>
                <CardDescription>{t.storagePage.estimatedDesc}</CardDescription>
              </div>
              <StatusBadge
                label={summary?.persisted ? t.storagePage.persistentBadge : t.storagePage.standardBadge}
                tone={summary?.persisted ? 'success' : 'neutral'}
                icon={<ShieldCheck className="h-3 w-3" aria-hidden="true" />}
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{t.storagePage.usageLabel}</span>
                <span className="font-mono tabular-nums">
                  {summary ? `${formatBytes(summary.usageBytes)} / ${formatBytes(summary.quotaBytes)}` : '--'}
                </span>
              </div>
              <Progress value={usedPct} />
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {t.storagePage.opfsMediaLabel}: {summary ? formatBytes(summary.opfsTotalBytes) : '--'} (
                {summary?.opfsFiles.length ?? 0} files)
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {!summary?.persisted && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const granted = await requestPersistentStorage();
                    toast.message(
                      granted
                        ? 'Persistent storage granted by browser'
                        : 'Browser kept standard quota management'
                    );
                    await refresh();
                  }}
                >
                  <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.storagePage.requestPersistent}</span>
                </Button>
              )}

              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await clearOpfsTempFragments();
                  toast.success('Cleared temporary OPFS fragments');
                  await refresh();
                }}
              >
                {t.storagePage.clearTemp}
              </Button>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="destructive">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.storagePage.clearAll}</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Clear all OPFS files and local metadata?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This deletes all OPFS media files, download records, local tracks, playlists, and history stored inside tm-youtube. Files already exported to your device Downloads folder remain untouched.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      destructive
                      onClick={async () => {
                        await clearAllOpfsMedia();
                        await Promise.all([
                          db.tracks.clear(),
                          db.playlists.clear(),
                          db.playlistItems.clear(),
                          db.downloadJobs.clear(),
                          db.history.clear(),
                          db.youtubeBookmarks.clear(),
                        ]);
                        clearYouTubeSearchHistory();
                        toast.success('Cleared all local app storage');
                        await refresh();
                      }}
                    >
                      Clear everything
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>{t.storagePage.opfsFilesTitle} ({summary?.opfsFiles.length ?? 0})</CardTitle>
            <CardDescription>{t.storagePage.opfsFilesDesc}</CardDescription>
          </CardHeader>
          <CardContent>
            {!summary?.opfsFiles.length ? (
              <p className="text-xs text-muted-foreground">{t.storagePage.noFiles}</p>
            ) : (
              <div className="divide-y divide-border">
                {summary.opfsFiles.map((file) => (
                  <div key={file.name} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-xs text-foreground">{file.name}</p>
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatBytes(file.sizeBytes)} · {formatRelativeDate(file.lastModified)}
                      </p>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${file.name}`}
                      className="h-9 w-9 md:h-7 md:w-7 shrink-0"
                      onClick={async () => {
                        await deleteOpfsFile(file.name);
                        const matchingJobs = await db.downloadJobs
                          .filter((j) => j.opfsKey === file.name)
                          .toArray();
                        for (const job of matchingJobs) {
                          await db.downloadJobs.update(job.id, {
                            status: 'deleted',
                            opfsKey: undefined,
                            updatedAt: Date.now(),
                          });
                        }
                        const matchingTracks = await db.tracks
                          .filter((trk) => trk.opfsKey === file.name)
                          .toArray();
                        for (const trk of matchingTracks) {
                          await db.playlistItems.where('trackId').equals(trk.id).delete();
                          await db.tracks.delete(trk.id);
                        }
                        toast.success(`Removed ${file.name}`);
                        await refresh();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-12">
          <CardHeader>
            <CardTitle>{t.storagePage.backupTitle}</CardTitle>
            <CardDescription>{t.storagePage.backupDesc}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleExport()}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.storagePage.exportBackup}</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.storagePage.importBackup}</span>
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleImport(file);
              }}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
