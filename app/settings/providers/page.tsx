'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Ban, CheckCircle2, Clock, Cpu, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { StatusBadge } from '@/components/shared/status-badge';
import { WasmRuntimeCard } from '@/components/shared/wasm-runtime-card';
import {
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
      toast.success('Worker RPC probe completed');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Worker probe failed');
    } finally {
      client.terminate();
      setProbing(false);
    }
  };

  const complianceMatrix = React.useMemo(() => getLicenseComplianceMatrix(), []);

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center gap-2.5">
        <Button size="sm" variant="outline" asChild>
          <Link href="/settings">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.nav.settings}</span>
          </Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">{t.settings.providersTitle}</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Capability &amp; Compliance Matrix</CardTitle>
          <CardDescription>
            Every download adapter is capability-scoped and policy-gated.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border">
          {providers.map((prov) => {
            return (
              <div key={prov.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-foreground">{prov.displayName}</p>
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
                  <p className="font-mono text-[11px] text-muted-foreground">id: {prov.id}</p>
                </div>

                <Switch
                  checked={prov.enabled}
                  aria-label={`Toggle ${prov.displayName}`}
                  onCheckedChange={(checked) => void toggleProvider(prov, checked)}
                />
              </div>
            );
          })}
        </CardContent>
      </Card>

      <WasmRuntimeCard />

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>{t.providersRuntime.runtimeTitle}</span>
            </CardTitle>
            <CardDescription>{t.providersRuntime.runtimeDesc}</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={probing}
            onClick={() => void handleRunWorkerProbe()}
          >
            <span>{probing ? t.providersRuntime.probing : t.providersRuntime.runProbe}</span>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {runtimeCaps && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t.providersRuntime.webWorker}</span>
                <StatusBadge
                  label={runtimeCaps.hasWebWorker ? t.providersRuntime.supported : t.providersRuntime.unavailable}
                  tone={runtimeCaps.hasWebWorker ? 'success' : 'warning'}
                />
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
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
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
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
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t.providersRuntime.deviceMemory}</span>
                <span className="font-mono font-semibold text-foreground">
                  {runtimeCaps.deviceMemoryGb !== null ? `${runtimeCaps.deviceMemoryGb} GB` : '—'}
                </span>
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t.providersRuntime.wasmCeiling}</span>
                <span className="font-mono font-semibold text-foreground">
                  {runtimeCaps.recommendedMaxWasmSizeMb} MB
                </span>
              </div>
              <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t.providersRuntime.clientEngine}</span>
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
                  tone={engineStatus === 'ready' ? 'success' : engineStatus === 'failed' ? 'danger' : 'neutral'}
                />
              </div>
              {workerProbe && (
                <div className="rounded-[8px] border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Worker Cores</span>
                  <span className="font-mono font-semibold text-foreground">
                    {workerProbe.hardwareConcurrency}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-border space-y-2">
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                <span>{t.providersRuntime.complianceTitle}</span>
              </p>
              <p className="text-xs text-muted-foreground">{t.providersRuntime.complianceDesc}</p>
            </div>
            <div className="divide-y divide-border rounded-[8px] border border-border px-3">
              {complianceMatrix.map((item) => (
                <div key={item.id} className="py-2.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{item.name}</p>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge label={item.license} tone="neutral" />
                      <StatusBadge
                        label={item.status}
                        tone={item.status === 'active' ? 'success' : 'warning'}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{item.notes}</p>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
