'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Ban, CheckCircle2, Clock, Cpu, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { StatusBadge } from '@/components/shared/status-badge';
import { CookieVaultCard } from '@/components/shared/cookie-vault-card';
import { NativeCompanionCard } from '@/components/settings/native-companion-card';
import { WasmRuntimeCard } from '@/components/shared/wasm-runtime-card';
import {
  getClientEngineErrorCode,
  getClientEngineStatus,
  subscribeEngineState,
  type ClientEngineStatus,
} from '@/modules/downloader/extractors/ytDlpClient';
import {
  detectRuntimeCapabilities,
  getLicenseComplianceMatrix,
  type RuntimeCapabilities,
} from '@/modules/downloader/workers/extractorCapabilities';
import {
  WorkerRpcClient,
  type WorkerProbeResult,
} from '@/modules/downloader/workers/workerRpcClient';
import {
  db,
  ensureDefaultSeedData,
  toggleProviderEnabled,
  type ProviderConfigRecord,
} from '@/storage/db/mediaDb';
import { useT } from '@/stores/preferences-store';

export default function ProvidersSettingsPage() {
  const { t } = useT();
  const [providers, setProviders] = React.useState<ProviderConfigRecord[]>([]);
  const [runtimeCaps, setRuntimeCaps] = React.useState<RuntimeCapabilities | null>(null);
  const [workerProbe, setWorkerProbe] = React.useState<WorkerProbeResult | null>(null);
  const [probing, setProbing] = React.useState(false);
  const [engineStatus, setEngineStatus] = React.useState<ClientEngineStatus | null>(null);

  const load = React.useCallback(async () => {
    await ensureDefaultSeedData();
    const list = await db.providerConfigs.toArray();
    setProviders(list);
  }, []);

  React.useEffect(() => {
    let active = true;
    const unsubscribe = subscribeEngineState((nextStatus) => {
      if (active) setEngineStatus(nextStatus);
    });
    ensureDefaultSeedData()
      .then(() => db.providerConfigs.toArray())
      .then((list) => {
        if (active) {
          setProviders(list);
          setRuntimeCaps(detectRuntimeCapabilities());
          setEngineStatus(getClientEngineStatus());
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const toggleProvider = async (prov: ProviderConfigRecord, enabled: boolean) => {
    await toggleProviderEnabled(prov.id, enabled);
    await load();
  };

  const handleRunWorkerProbe = async () => {
    setProbing(true);
    const client = new WorkerRpcClient();
    try {
      const result = await client.probeCapabilities();
      setWorkerProbe(result);
      toast.success(t.providersRuntime.probeDone);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.providersRuntime.probeFailed);
    } finally {
      client.terminate();
      setProbing(false);
    }
  };

  const complianceMatrix = React.useMemo(() => getLicenseComplianceMatrix(), []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <Button size="sm" variant="outline" asChild>
          <Link href="/settings">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.nav.settings}</span>
          </Link>
        </Button>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">{t.settings.providersTitle}</h1>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-start">
        <Card className="xl:col-span-5">
          <CardHeader>
            <CardTitle>{t.providersRuntime.matrixTitle}</CardTitle>
            <CardDescription>{t.providersRuntime.matrixDesc}</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {providers.map((prov) => {
              return (
                <div key={prov.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-foreground break-words">
                        {prov.displayName}
                      </p>
                      <StatusBadge
                        label={prov.policyStatus}
                        tone={
                          prov.policyStatus === 'allowed'
                            ? 'success'
                            : prov.policyStatus === 'blocked'
                              ? 'danger'
                              : 'warning'
                        }
                        icon={
                          prov.policyStatus === 'allowed' ? (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          ) : prov.policyStatus === 'blocked' ? (
                            <Ban className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Clock className="h-3 w-3" aria-hidden="true" />
                          )
                        }
                      />
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground break-all">
                      id: {prov.id}
                    </p>
                  </div>

                  <Switch
                    checked={prov.enabled}
                    aria-label={t.common.toggleNamed.replace('{name}', prov.displayName)}
                    onCheckedChange={(checked) => void toggleProvider(prov, checked)}
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="xl:col-span-7">
          <WasmRuntimeCard />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-start">
        <div className="xl:col-span-7">
          <CookieVaultCard />
        </div>
        <div className="xl:col-span-5">
          <NativeCompanionCard />
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span>{t.providersRuntime.runtimeTitle}</span>
            </CardTitle>
            <CardDescription>{t.providersRuntime.runtimeDesc}</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={probing}
            onClick={() => void handleRunWorkerProbe()}
            className="self-start sm:self-auto shrink-0"
          >
            <span>{probing ? t.providersRuntime.probing : t.providersRuntime.runProbe}</span>
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {runtimeCaps && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 text-xs">
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-muted-foreground">{t.providersRuntime.webWorker}</span>
                <StatusBadge
                  label={runtimeCaps.hasWebWorker ? t.providersRuntime.supported : t.providersRuntime.unavailable}
                  tone={runtimeCaps.hasWebWorker ? 'success' : 'warning'}
                />
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-muted-foreground">{t.providersRuntime.jspiSupport}</span>
                <StatusBadge
                  label={
                    (workerProbe ? workerProbe.hasJspiInWorker : runtimeCaps.hasJspi)
                      ? t.providersRuntime.supported
                      : t.providersRuntime.unavailable
                  }
                  tone={
                    (workerProbe ? workerProbe.hasJspiInWorker : runtimeCaps.hasJspi)
                      ? 'success'
                      : 'neutral'
                  }
                />
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-muted-foreground">{t.providersRuntime.opfsSupport}</span>
                <StatusBadge
                  label={
                    (workerProbe ? workerProbe.hasOpfsInWorker : runtimeCaps.hasOpfs)
                      ? t.providersRuntime.supported
                      : t.providersRuntime.unavailable
                  }
                  tone={
                    (workerProbe ? workerProbe.hasOpfsInWorker : runtimeCaps.hasOpfs)
                      ? 'success'
                      : 'warning'
                  }
                />
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-muted-foreground">{t.providersRuntime.deviceMemory}</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {runtimeCaps.deviceMemoryGb !== null ? `${runtimeCaps.deviceMemoryGb} GB` : '—'}
                </span>
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-muted-foreground">{t.providersRuntime.wasmCeiling}</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {runtimeCaps.recommendedMaxWasmSizeMb} MB
                </span>
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-muted-foreground">{t.providersRuntime.clientEngine}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge
                    label={
                      engineStatus === 'ready'
                        ? t.providersRuntime.clientEngineReady
                        : engineStatus === 'loading'
                          ? t.providersRuntime.clientEngineLoading
                          : engineStatus === 'failed'
                            ? t.providersRuntime.clientEngineFailed
                            : engineStatus === 'idle'
                              ? t.providersRuntime.clientEngineIdle
                              : t.providersRuntime.clientEngineUnsupported
                    }
                    tone={
                      engineStatus === 'ready'
                        ? 'success'
                        : engineStatus === 'failed'
                          ? 'danger'
                          : 'neutral'
                    }
                  />
                  {engineStatus === 'failed' && (
                    <span className="font-mono text-[10px] text-destructive break-all">
                      {getClientEngineErrorCode() ?? 'ENGINE_INITIALIZATION_FAILED'}
                    </span>
                  )}
                </div>
              </div>
              {workerProbe && (
                <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <span className="text-muted-foreground">{t.providersRuntime.workerCores}</span>
                  <span className="font-mono font-semibold text-foreground tabular-nums">
                    {workerProbe.hardwareConcurrency}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-border space-y-2.5">
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden="true" />
                <span>{t.providersRuntime.complianceTitle}</span>
              </p>
              <p className="text-xs text-muted-foreground">{t.providersRuntime.complianceDesc}</p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {complianceMatrix.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[8px] border border-border bg-muted/20 p-3 space-y-1.5 min-w-0"
                >
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between min-w-0">
                    <p className="text-xs font-semibold text-foreground break-words">
                      {item.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                      <StatusBadge label={item.license} tone="neutral" />
                      <StatusBadge
                        label={item.status}
                        tone={item.status === 'active' ? 'success' : 'warning'}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground break-words">
                    {item.notes}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
