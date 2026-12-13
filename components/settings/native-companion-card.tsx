'use client';

import * as React from 'react';
import {
  Fingerprint,
  KeyRound,
  Lock,
  LockOpen,
  Radio,
  Settings2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import type {
  NativeCredentialVaultStatus,
  PlatformCapabilities,
} from '@/modules/platform/platformTypes';
import { useT } from '@/stores/preferences-store';

function vaultTone(status: NativeCredentialVaultStatus['validationStatus']): StatusTone {
  switch (status) {
    case 'ready':
      return 'success';
    case 'locked':
      return 'warning';
    case 'needs-reimport':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function NativeCompanionCard({ className }: { className?: string }) {
  const { t } = useT();
  const caps = React.useSyncExternalStore(
    (cb) => androidNativeBridge.subscribeCapabilities(() => cb()),
    () => androidNativeBridge.getCapabilities(),
    (): PlatformCapabilities | null => null
  );

  const [vault, setVault] = React.useState<NativeCredentialVaultStatus | null>(null);
  const [busy, setBusy] = React.useState(false);

  const isNative = caps?.platform === 'android-native';
  const hasNativeVault = Boolean(isNative && caps?.nativeCredentialVault);

  React.useEffect(() => {
    let active = true;
    void androidNativeBridge.initialize().catch(() => undefined);
    const unsubVault = androidNativeBridge.subscribeEvent<NativeCredentialVaultStatus>(
      'NATIVE_VAULT_STATUS_CHANGED',
      (next) => {
        if (active) setVault(next);
      }
    );
    if (hasNativeVault) {
      void androidNativeBridge
        .getLocalCredentialStatus()
        .then((next) => {
          if (active) setVault(next);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
      unsubVault();
    };
  }, [hasNativeVault]);

  const openNativeSettings = async () => {
    try {
      await androidNativeBridge.openNativeSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const refreshVaultStatus = async () => {
    const next = await androidNativeBridge.getLocalCredentialStatus().catch(() => null);
    if (next) setVault(next);
  };

  const runAction = async (fn: () => Promise<NativeCredentialVaultStatus>) => {
    setBusy(true);
    try {
      const next = await fn();
      setVault(next);
    } catch (err) {
      // Only codes and fixed copy are shown; a jar is never part of an error.
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('CREDENTIAL_LOCKED') || message.includes('NEEDS_REIMPORT')) {
        await refreshVaultStatus();
      }
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const vaultStatusLabel = (v: NativeCredentialVaultStatus['validationStatus']) => {
    switch (v) {
      case 'ready':
        return t.nativeCompanion.vaultStatusReady;
      case 'locked':
        return t.nativeCompanion.vaultStatusLocked;
      case 'needs-reimport':
        return t.nativeCompanion.vaultStatusNeedsReimport;
      default:
        return t.nativeCompanion.vaultStatusNotConfigured;
    }
  };

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <span>{t.nativeCompanion.title}</span>
          </CardTitle>
          <StatusBadge
            label={
              caps === null
                ? '…'
                : isNative
                  ? t.nativeCompanion.badgeNative
                  : t.nativeCompanion.badgeWeb
            }
            tone={isNative ? 'success' : 'neutral'}
          />
        </div>
        <CardDescription>{t.nativeCompanion.desc}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        {isNative && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border p-3">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t.nativeCompanion.openSettingsDesc}
            </p>
            <Button size="sm" variant="outline" onClick={() => void openNativeSettings()}>
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.nativeCompanion.openSettingsBtn}</span>
            </Button>
          </div>
        )}

        <div className="rounded-[8px] border border-border bg-muted/40 p-3 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Radio className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>{t.nativeCompanion.media3Label}</span>
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {isNative && caps?.nativePlayback
                ? t.nativeCompanion.media3Active
                : t.nativeCompanion.media3WebFallback}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t.nativeCompanion.opfsNote}
          </p>
        </div>

        {hasNativeVault ? (
          <div className="space-y-3 rounded-[8px] border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <KeyRound className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>{t.nativeCompanion.vaultTitle}</span>
              </span>
              {vault && (
                <StatusBadge
                  label={vaultStatusLabel(vault.validationStatus)}
                  tone={vaultTone(vault.validationStatus)}
                />
              )}
            </div>

            {vault && (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-[6px] bg-muted/40 px-2.5 py-2">
                  <p className="text-[11px] text-muted-foreground">{t.nativeCompanion.rowsLabel}</p>
                  <p className="font-mono font-semibold tabular-nums text-foreground">
                    {vault.importedRowCount}
                  </p>
                </div>
                <div className="rounded-[6px] bg-muted/40 px-2.5 py-2">
                  <p className="text-[11px] text-muted-foreground">{t.nativeCompanion.domainsLabel}</p>
                  <p className="font-mono font-semibold tabular-nums text-foreground">
                    {vault.relevantDomainCount}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="native-remember-switch" className="text-foreground">
                  {t.nativeCompanion.rememberLabel}
                </label>
                <Switch
                  id="native-remember-switch"
                  checked={Boolean(vault?.rememberOnDevice)}
                  disabled={busy}
                  onCheckedChange={(checked) =>
                    void runAction(() =>
                      androidNativeBridge.setLocalCredentialOptions({
                        rememberOnDevice: checked,
                      })
                    )
                  }
                />
              </div>

              {vault?.biometricAvailable && (
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="native-biometric-switch"
                    className="flex items-center gap-1.5 text-foreground"
                  >
                    <Fingerprint className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span>{t.nativeCompanion.biometricLabel}</span>
                  </label>
                  <Switch
                    id="native-biometric-switch"
                    checked={Boolean(vault?.biometricEnabled)}
                    disabled={busy}
                    onCheckedChange={(checked) =>
                      void runAction(() =>
                        androidNativeBridge.setLocalCredentialOptions({
                          biometricEnabled: checked,
                        })
                      )
                    }
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void runAction(() => androidNativeBridge.importLocalCredential(['youtube.com']))
                }
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {vault?.configured ? t.nativeCompanion.replaceBtn : t.nativeCompanion.importBtn}
                </span>
              </Button>

              {vault?.configured && vault.locked && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void runAction(() => androidNativeBridge.unlockLocalCredential())}
                >
                  <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.nativeCompanion.unlockBtn}</span>
                </Button>
              )}

              {vault?.configured && !vault.locked && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void runAction(() => androidNativeBridge.lockLocalCredential())}
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.nativeCompanion.lockBtn}</span>
                </Button>
              )}

              {vault?.configured && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void runAction(() => androidNativeBridge.deleteLocalCredential())}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.nativeCompanion.deleteBtn}</span>
                </Button>
              )}
            </div>

            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary mt-0.5" aria-hidden="true" />
              <span>{t.nativeCompanion.privacyNote}</span>
            </p>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t.nativeCompanion.credentialUseNote}
            </p>
          </div>
        ) : (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t.nativeCompanion.webOnlyHint}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
