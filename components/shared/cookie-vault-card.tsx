'use client';

import * as React from 'react';
import { FileKey2, Lock, LockOpen, ShieldAlert, Trash2, Upload } from 'lucide-react';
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
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge';
import {
  getClientEngineStatus,
  getExtractionProxyHost,
  getLastExtractorOutcome,
  subscribeEngineState,
  type ClientEngineStatus,
  type ExtractorOutcome,
} from '@/modules/downloader/extractors/ytDlpClient';
import {
  deleteCookieVault,
  getCookieVaultSnapshot,
  importCookieJar,
  lockCookieVault,
  unlockCookieVault,
  type CookieVaultSnapshot,
} from '@/modules/youtube/cookieVault/localCookieVault';
import { MAX_COOKIE_FILE_BYTES } from '@/modules/youtube/cookieVault/netscapeCookies';
import { useT } from '@/stores/preferences-store';
import type { TranslationDictionary } from '@/lib/i18n';

type VaultMessages = TranslationDictionary['cookieVault'];

const STATUS_TONE: Record<CookieVaultSnapshot['status'], StatusTone> = {
  'not-configured': 'neutral',
  'session-only': 'info',
  'saved-locked': 'warning',
  'saved-unlocked': 'success',
  'needs-attention': 'danger',
};

function statusLabel(status: CookieVaultSnapshot['status'], t: VaultMessages): string {
  switch (status) {
    case 'session-only':
      return t.statusSessionOnly;
    case 'saved-locked':
      return t.statusSavedLocked;
    case 'saved-unlocked':
      return t.statusSavedUnlocked;
    case 'needs-attention':
      return t.statusNeedsAttention;
    default:
      return t.statusNotConfigured;
  }
}

/** Maps error codes to distinct messages; never includes cookie names or values. */
function describeError(err: unknown, t: VaultMessages): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('COOKIE_FILE_NO_SUPPORTED_DOMAINS')) return t.errorNoDomains;
  if (message.includes('COOKIE_FILE_INVALID')) return t.errorInvalid;
  if (message.includes('COOKIE_VAULT_LOCKED')) return t.errorLocked;
  if (message.includes('COOKIE_VAULT_DECRYPT_FAILED')) return t.errorDecrypt;
  if (message.includes('COOKIE_VAULT_STORAGE_UNAVAILABLE')) return t.errorStorage;
  if (message.includes('COOKIE_VAULT_QUOTA') || message.includes('QuotaExceeded'))
    return t.errorQuota;
  if (message.includes('YOUTUBE_AUTH_REQUIRED')) return t.errorAuthRequired;
  if (message.includes('YOUTUBE_BOT_CHALLENGE')) return t.errorBotChallenge;
  if (
    message.includes('YOUTUBE_PROXY_UNTRUSTED_OR_UNAVAILABLE') ||
    message.includes('EXTRACTION_PROXY_UNAVAILABLE') ||
    message.includes('EXTRACTION_PROXY_INVALID')
  ) {
    return t.errorProxy;
  }
  if (message.includes('CLIENT_ENGINE_UNSUPPORTED')) return t.errorUnsupported;
  return t.errorGeneric;
}

export function CookieVaultCard() {
  const { t } = useT();
  const caps = React.useSyncExternalStore(
    (cb) => androidNativeBridge.subscribeCapabilities(() => cb()),
    () => androidNativeBridge.getCapabilities(),
    () => androidNativeBridge.getCapabilities()
  );
  const [snapshot, setSnapshot] = React.useState<CookieVaultSnapshot | null>(null);
  const [engineStatus, setEngineStatus] = React.useState<ClientEngineStatus>('idle');
  const [lastOutcome, setLastOutcome] = React.useState<ExtractorOutcome>('unknown');
  const [persistOnDevice, setPersistOnDevice] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pendingText, setPendingText] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const refresh = React.useCallback(async () => {
    setSnapshot(await getCookieVaultSnapshot().catch(() => null));
  }, []);

  React.useEffect(() => {
    let active = true;
    getCookieVaultSnapshot()
      .catch(() => null)
      .then((next) => {
        if (!active) return;
        setSnapshot(next);
        setEngineStatus(getClientEngineStatus());
        setLastOutcome(getLastExtractorOutcome());
      });
    const unsubscribe = subscribeEngineState(setEngineStatus);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const runImport = async (text: string, mode: 'session' | 'device') => {
    setBusy(true);
    setError(null);
    try {
      const result = await importCookieJar(text, mode);
      if (result.mode === 'device' && !result.degraded) {
        toast.success(t.cookieVault.importOk);
      } else if (result.degraded) {
        toast.warning(t.cookieVault.importDegraded);
      } else {
        toast.success(t.cookieVault.importSessionOk);
      }
      await refresh();
    } catch (err) {
      setError(describeError(err, t.cookieVault));
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    if (file.size > MAX_COOKIE_FILE_BYTES) {
      setError(t.cookieVault.errorInvalid);
      return;
    }
    const text = await file.text().catch(() => null);
    if (text === null) {
      setError(t.cookieVault.errorInvalid);
      return;
    }
    if (persistOnDevice) {
      setPendingText(text);
      return;
    }
    await runImport(text, 'session');
  };

  const handleUnlock = async () => {
    setBusy(true);
    setError(null);
    try {
      await unlockCookieVault();
      toast.success(t.cookieVault.unlockOk);
      await refresh();
    } catch (err) {
      setError(describeError(err, t.cookieVault));
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    lockCookieVault();
    setError(null);
    void refresh();
  };

  const handleDelete = async () => {
    setConfirmDelete(false);
    setBusy(true);
    setError(null);
    try {
      await deleteCookieVault();
      toast.success(t.cookieVault.deleteOk);
    } catch (err) {
      setError(describeError(err, t.cookieVault));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const status = snapshot?.status ?? 'not-configured';
  const isSaved = status === 'saved-locked' || status === 'saved-unlocked';

  // Inside the APK the native Keystore vault is the single credential source, so the
  // Web vault controls are hidden instead of offering a second vault.
  if (caps.platform === 'android-native' && caps.nativeCredentialUse === 'one-shot-js-memory') {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileKey2 className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <span>{t.cookieVault.title}</span>
            <StatusBadge label={t.cookieVault.apkManagedLabel} tone="info" />
          </CardTitle>
          <CardDescription>{t.cookieVault.apkManagedNotice}</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const isSession = status === 'session-only';
  const canPersist = snapshot?.storageAvailable !== false;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileKey2 className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <span>{t.cookieVault.title}</span>
          <StatusBadge label={statusLabel(status, t.cookieVault)} tone={STATUS_TONE[status]} />
        </CardTitle>
        <CardDescription>{t.cookieVault.desc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
            <p className="text-muted-foreground">{t.cookieVault.modeLabel}</p>
            <p className="font-medium text-foreground">
              {snapshot?.mode === 'device'
                ? t.cookieVault.modeDevice
                : snapshot?.mode === 'session'
                  ? t.cookieVault.modeSession
                  : '—'}
            </p>
          </div>
          <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
            <p className="text-muted-foreground">{t.cookieVault.rowsLabel}</p>
            <p className="font-mono font-semibold text-foreground tabular-nums">
              {snapshot?.importedRowCount ?? 0}
            </p>
          </div>
          <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
            <p className="text-muted-foreground">{t.cookieVault.domainsLabel}</p>
            <p className="font-mono font-semibold text-foreground tabular-nums">
              {snapshot?.relevantDomainCount ?? 0}
            </p>
          </div>
          <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1">
            <p className="text-muted-foreground">{t.cookieVault.updatedLabel}</p>
            <p className="font-medium text-foreground">
              {snapshot?.updatedAt ? new Date(snapshot.updatedAt).toLocaleString() : t.cookieVault.never}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
          <span>
            {t.cookieVault.engineLabel}:{' '}
            <span className="font-medium text-foreground">
              {engineStatus === 'ready'
                ? t.providersRuntime.clientEngineReady
                : engineStatus === 'loading'
                  ? t.providersRuntime.clientEngineLoading
                  : engineStatus === 'failed'
                    ? t.providersRuntime.clientEngineFailed
                    : engineStatus === 'unsupported'
                      ? t.providersRuntime.clientEngineUnsupported
                      : t.providersRuntime.clientEngineIdle}
            </span>
          </span>
          <span>
            {t.cookieVault.lastResultLabel}:{' '}
            <span className="font-medium text-foreground">
              {lastOutcome === 'success'
                ? t.cookieVault.lastResultSuccess
                : lastOutcome === 'auth-required'
                  ? t.cookieVault.lastResultAuth
                  : lastOutcome === 'bot-challenge'
                    ? t.cookieVault.lastResultBot
                    : lastOutcome === 'network-error'
                      ? t.cookieVault.lastResultNetwork
                      : lastOutcome === 'unsupported'
                        ? t.cookieVault.lastResultUnsupported
                        : t.cookieVault.lastResultUnknown}
            </span>
          </span>
        </div>

        <div className="rounded-[8px] border border-warning/30 bg-warning/10 p-3 space-y-1">
          <p className="flex items-center gap-1.5 font-semibold text-warning">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.cookieVault.proxyLabel}</span>
          </p>
          <p className="font-mono text-[11px] break-all text-foreground">
            {t.cookieVault.proxyHost}: {getExtractionProxyHost()}
          </p>
          <p className="leading-relaxed text-muted-foreground">{t.cookieVault.proxyTrustNotice}</p>
        </div>

        {canPersist ? (
          <div className="flex items-start justify-between gap-3 rounded-[8px] border border-border p-3">
            <div className="min-w-0 space-y-1">
              <label htmlFor="cookie-vault-persist" className="text-sm font-medium text-foreground">
                {t.cookieVault.persistenceLabel}
              </label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t.cookieVault.persistenceHint}
              </p>
            </div>
            <Switch
              id="cookie-vault-persist"
              checked={persistOnDevice}
              disabled={busy}
              onCheckedChange={setPersistOnDevice}
            />
          </div>
        ) : (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t.cookieVault.storageUnavailableNote}
          </p>
        )}

        {error && (
          <p role="alert" aria-live="polite" className="text-[11px] font-medium text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,text/plain"
            className="sr-only"
            aria-label={t.cookieVault.importBtn}
            onChange={(e) => void handleFile(e)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSaved ? t.cookieVault.replaceBtn : t.cookieVault.importBtn}</span>
          </Button>
          {status === 'saved-locked' && (
            <Button size="sm" disabled={busy} onClick={() => void handleUnlock()}>
              <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.cookieVault.unlockBtn}</span>
            </Button>
          )}
          {status === 'saved-unlocked' && (
            <Button size="sm" variant="outline" disabled={busy} onClick={handleLock}>
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.cookieVault.lockBtn}</span>
            </Button>
          )}
          {isSession && (
            <Button size="sm" variant="outline" disabled={busy} onClick={handleLock}>
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.cookieVault.clearSessionBtn}</span>
            </Button>
          )}
          {(isSaved || status === 'needs-attention') && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.cookieVault.deleteBtn}</span>
            </Button>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-muted-foreground">{t.cookieVault.privacyNote}</p>
      </CardContent>

      <AlertDialog open={pendingText !== null} onOpenChange={(open) => !open && setPendingText(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.cookieVault.consentTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.cookieVault.consentDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cookieVault.cancelAction}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const text = pendingText;
                setPendingText(null);
                if (text) void runImport(text, 'device');
              }}
            >
              {t.cookieVault.consentConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.cookieVault.deleteConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.cookieVault.deleteConfirmDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cookieVault.cancelAction}</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void handleDelete()}>
              {t.cookieVault.deleteConfirmAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
