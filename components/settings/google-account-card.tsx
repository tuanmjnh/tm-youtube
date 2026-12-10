'use client';

import * as React from 'react';
import Image from 'next/image';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCircle2,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { cn } from '@/lib/utils';
import { getGoogleAuthRuntimeConfig } from '@/modules/google/auth/firebaseClient';
import { useGoogleAccountStore } from '@/stores/google-account-store';
import { useT } from '@/stores/preferences-store';

function formatTimestamp(ms: number | undefined, locale: string, fallback: string): string {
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

export function GoogleAccountPanel() {
  const { t, locale } = useT();
  const status = useGoogleAccountStore((s) => s.status);
  const profile = useGoogleAccountStore((s) => s.profile);
  const hasInMemoryToken = useGoogleAccountStore((s) => s.hasInMemoryToken);
  const dataset = useGoogleAccountStore((s) => s.dataset);
  const error = useGoogleAccountStore((s) => s.error);
  const isSyncing = useGoogleAccountStore((s) => s.isSyncing);

  const signInWithGoogle = useGoogleAccountStore((s) => s.signInWithGoogle);
  const connectYouTubeReadOnly = useGoogleAccountStore((s) => s.connectYouTubeReadOnly);
  const refreshAllData = useGoogleAccountStore((s) => s.refreshAllData);
  const disconnect = useGoogleAccountStore((s) => s.disconnect);
  const clearLocalGoogleData = useGoogleAccountStore((s) => s.clearLocalGoogleData);
  const exportLocalSnapshot = useGoogleAccountStore((s) => s.exportLocalSnapshot);

  const [failedAvatarUrl, setFailedAvatarUrl] = React.useState<string | null>(null);
  const runtimeConfig = React.useMemo(() => getGoogleAuthRuntimeConfig(), []);

  const avatarFailed = Boolean(profile?.pictureUrl && failedAvatarUrl === profile.pictureUrl);
  const datasetMeta = dataset?.meta;

  const latestRefreshMs = React.useMemo(() => {
    if (!datasetMeta) return undefined;
    let latest = 0;
    for (const entry of Object.values(datasetMeta)) {
      if (entry.fetchedAt > latest) latest = entry.fetchedAt;
    }
    return latest || undefined;
  }, [datasetMeta]);

  const identityText = profile ? t.google.statusIdentityOnly : t.google.statusDisconnected;
  const youtubeStatusText =
    status === 'youtube-authorized' && hasInMemoryToken
      ? t.google.statusAuthorized
      : status === 'loading'
        ? t.google.statusLoading
        : status === 'offline-with-cache'
          ? t.google.statusOfflineCache
          : status === 'permission-denied'
            ? t.google.statusPermissionDenied
            : status === 'token-expired'
              ? t.google.statusTokenExpired
              : status === 'error'
                ? t.google.statusError
                : t.google.statusDisconnected;

  const handleExportJson = async () => {
    const payload = await exportLocalSnapshot();
    if (!payload) return;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tm-youtube-google-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(t.google.exportSuccess);
  };

  return (
    <div className="space-y-4">
        {!runtimeConfig.configured && (
          <div className="flex items-start gap-2.5 border-y border-warning/35 bg-warning/5 py-2.5 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-medium">{t.google.notConfiguredTitle}</p>
              <p className="text-muted-foreground">{t.google.notConfiguredDesc}</p>
            </div>
          </div>
        )}

        {/* Identity Row */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {profile?.pictureUrl && !avatarFailed ? (
              <Image
                src={profile.pictureUrl}
                alt={profile.name || profile.email || 'Google account avatar'}
                width={40}
                height={40}
                referrerPolicy="no-referrer"
                onError={() => setFailedAvatarUrl(profile.pictureUrl ?? null)}
                className="h-10 w-10 shrink-0 rounded-full object-cover border border-border"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                <UserCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-foreground truncate">
                {profile?.name || profile?.email || t.google.statusDisconnected}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {profile?.email && <span className="truncate">{profile.email}</span>}
                {profile?.email && <span aria-hidden="true">·</span>}
                <span>
                  {t.google.identityLabel}: {identityText}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!profile ? (
              <Button
                size="sm"
                onClick={() => void signInWithGoogle()}
                disabled={!runtimeConfig.configured || status === 'loading'}
                className="whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.google.signInBtn}</span>
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void signInWithGoogle()}
                  disabled={!runtimeConfig.configured || status === 'loading'}
                  className="whitespace-nowrap shrink-0"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.google.signInBtn}</span>
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="outline" className="whitespace-nowrap shrink-0">
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.google.disconnectBtn}</span>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t.google.disconnectConfirmTitle}</AlertDialogTitle>
                      <AlertDialogDescription>{t.google.disconnectConfirmDesc}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="flex-col sm:flex-row gap-2">
                      <AlertDialogCancel>{t.youtube.cancel}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => {
                          void disconnect({ revokeRemotePermission: false, clearCachedData: false }).then(() =>
                            toast.success(t.google.disconnectedToast)
                          );
                        }}
                      >
                        {t.google.disconnectOnly}
                      </AlertDialogAction>
                      <AlertDialogAction
                        destructive
                        onClick={() => {
                          void disconnect({ revokeRemotePermission: true, clearCachedData: true }).then(() =>
                            toast.success(t.google.revokedToast)
                          );
                        }}
                      >
                        {t.google.disconnectAndClear}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
        </div>

        {/* Separate YouTube Read-Only Authorization Section */}
        <div className="border-t border-border pt-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                {status === 'youtube-authorized' && hasInMemoryToken ? (
                  <ShieldCheck className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                ) : status === 'offline-with-cache' ? (
                  <WifiOff className="h-4 w-4 text-warning shrink-0" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                )}
                <span>
                  {t.google.youtubeScopeLabel}: {youtubeStatusText}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground font-mono tabular-nums">
                <span>
                  {t.google.lastRefreshed}:{' '}
                  {formatTimestamp(latestRefreshMs, locale, t.google.neverRefreshed)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{t.google.cachedOnDevice}</span>
              </div>
            </div>

            {profile && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!hasInMemoryToken ? (
                  <Button
                    size="sm"
                    onClick={() => void connectYouTubeReadOnly()}
                    disabled={!runtimeConfig.configured || status === 'loading'}
                    className="whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {profile.youtubeAuthorizationState === 'authorized-before'
                        ? t.google.reconnectBtn
                        : t.google.connectYoutubeBtn}
                    </span>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void refreshAllData(true)}
                    disabled={isSyncing}
                    className="whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{t.google.refreshBtn}</span>
                  </Button>
                )}
              </div>
            )}
          </div>

          {(!profile || !hasInMemoryToken) && (
            <div className="border-t border-border/60 pt-2.5 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">{t.google.consentPreviewTitle}</p>
              <p className="leading-relaxed">{t.google.consentPreviewBody}</p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 border-t border-destructive/30 pt-2.5 text-xs text-destructive"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p>{error.message}</p>
                {error.code === 'unauthorized-domain' && (
                  <p className="font-mono text-[11px] text-muted-foreground break-all">
                    {t.google.authDomainNote}: {runtimeConfig.redirectHandlerUri}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Device Cache Controls + Privacy Statement */}
        <div className="border-t border-border pt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] leading-relaxed text-muted-foreground max-w-2xl">
            {t.google.privacyNotice}
          </p>

          {profile && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                size="xs"
                variant="outline"
                onClick={() => void handleExportJson()}
                className="whitespace-nowrap shrink-0"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>{t.google.exportJsonBtn}</span>
              </Button>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    size="xs"
                    variant="outline"
                    className="text-destructive hover:text-destructive whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>{t.google.clearCacheBtn}</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t.google.clearConfirmTitle}</AlertDialogTitle>
                    <AlertDialogDescription>{t.google.clearConfirmDesc}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t.youtube.cancel}</AlertDialogCancel>
                    <AlertDialogAction
                      destructive
                      onClick={() => {
                        void clearLocalGoogleData(false).then(() =>
                          toast.success(t.google.cacheCleared)
                        );
                      }}
                    >
                      {t.google.clearConfirmAction}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
    </div>
  );
}

export function GoogleAccountCard({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <Card className={cn('md:col-span-12', className)}>
      <CardHeader>
        <CardTitle>{t.google.settingsCardTitle}</CardTitle>
        <CardDescription>{t.google.settingsCardDesc}</CardDescription>
      </CardHeader>
      <CardContent>
        <GoogleAccountPanel />
      </CardContent>
    </Card>
  );
}
