'use client';

import * as React from 'react';
import { Download, PlusSquare, RefreshCw, Share, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getPlatformInfo } from '@/lib/platform';
import { androidNativeBridge } from '@/modules/platform/androidNativeBridge';
import { useT } from '@/stores/preferences-store';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const emptySubscribe = () => () => {};

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [installedOverride, setInstalledOverride] = React.useState(false);

  const isStandalone = React.useSyncExternalStore(
    emptySubscribe,
    () => getPlatformInfo().isStandalone,
    () => false
  );

  const isIOS = React.useSyncExternalStore(
    emptySubscribe,
    () => getPlatformInfo().isIOS,
    () => false
  );

  React.useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalledOverride(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstalledOverride(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: isStandalone || installedOverride,
    isIOS,
    install,
  };
}

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = React.useState(false);
  const [showManualGuide, setShowManualGuide] = React.useState(false);
  const { t } = useT();

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <Button size="sm" variant="outline" onClick={() => void install()} className="min-h-[40px] md:min-h-0">
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{t.header.install}</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[40px] md:min-h-0"
        >
          <Share className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.header.install}</span>
        </Button>
        <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{t.pwa.iosTitle}</DialogTitle>
              <DialogDescription>{t.pwa.iosDesc}</DialogDescription>
            </DialogHeader>
            <ol className="mt-3 space-y-2.5 text-xs text-foreground">
              <li className="flex items-start gap-2.5 rounded-[8px] border border-border bg-muted/40 p-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-primary/15 text-primary">
                  <Share className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground mr-1">
                    1.
                  </span>
                  <span>{t.pwa.iosStep1}</span>
                </div>
              </li>
              <li className="flex items-start gap-2.5 rounded-[8px] border border-border bg-muted/40 p-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-primary/15 text-primary">
                  <PlusSquare className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground mr-1">
                    2.
                  </span>
                  <span>{t.pwa.iosStep2}</span>
                </div>
              </li>
              <li className="px-1 text-[11px] text-muted-foreground">
                <span className="font-mono tabular-nums mr-1">3.</span>
                <span>{t.pwa.iosStep3}</span>
              </li>
            </ol>
            <div className="mt-4 flex justify-end">
              <Button size="sm" onClick={() => setShowIOSGuide(false)}>
                {t.pwa.done}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setShowManualGuide(true)}
        className="min-h-[40px] md:min-h-0"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{t.header.install}</span>
      </Button>
      <Dialog open={showManualGuide} onOpenChange={setShowManualGuide}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.settings.pwaTitle}</DialogTitle>
            <DialogDescription>{t.settings.pwaManual}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function useOnlineStatus() {
  return React.useSyncExternalStore(
    subscribeOnline,
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
    () => true
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { t } = useT();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 rounded-[6px] border border-warning/35 bg-warning/10 px-2 py-1 text-[11px] font-medium text-warning whitespace-nowrap shrink-0"
    >
      <WifiOff className="h-3 w-3" aria-hidden="true" />
      <span>{t.header.offline}</span>
    </div>
  );
}

export function ServiceWorkerRegistrar() {
  const [waitingWorker, setWaitingWorker] = React.useState<ServiceWorker | null>(null);
  const { t } = useT();

  React.useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    // The APK owns a versioned asset bundle; a service worker cache would shadow it.
    if (androidNativeBridge.hasNativeBridgeTransport()) return;

    // sw.js serves /_next/static/* cache-first, but dev chunk URLs are not content-hashed,
    // so a stale cache pins old JS and breaks hydration. Unregister it in dev instead.
    if (process.env.NODE_ENV !== 'production') {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .catch(() => undefined);
      if (typeof caches !== 'undefined') {
        void caches
          .keys()
          .then((keys) =>
            Promise.all(
              keys
                .filter((key) => key.startsWith('tm-youtube-shell-'))
                .map((key) => caches.delete(key))
            )
          )
          .catch(() => undefined);
      }
      return;
    }

    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(newWorker);
            }
          });
        });
      })
      .catch(() => undefined);
  }, []);

  if (!waitingWorker) return null;

  return (
    <div className="fixed right-4 top-16 z-[60] flex items-center gap-2 rounded-[8px] border border-border bg-card px-3 py-2 shadow-lg">
      <span className="text-xs font-medium text-foreground">{t.pwa.updateReady}</span>
      <Button
        size="xs"
        onClick={() => {
          waitingWorker.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        }}
      >
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        {t.pwa.reload}
      </Button>
    </div>
  );
}
