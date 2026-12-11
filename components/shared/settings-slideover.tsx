'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, HardDrive, Settings, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AppearanceControls } from '@/components/shared/appearance-controls';
import { PWAInstallButton, usePWAInstall } from '@/components/shared/pwa-controls';
import { useIsMobile } from '@/hooks/use-mobile';
import { useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

export function SettingsSlideover() {
  const isMobile = useIsMobile();
  const open = useUiStore((s) => s.settingsSlideoverOpen);
  const setOpen = useUiStore((s) => s.setSettingsSlideoverOpen);
  const { t } = useT();
  const { isInstallable, isInstalled } = usePWAInstall();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent side={isMobile ? 'bottom' : 'right'} className="p-0 md:p-0">
        <DialogHeader className="border-b border-border px-4 pt-2 pb-3 pr-12 sm:px-5 md:pt-5">
          <DialogTitle>{t.settings.quickSettingsTitle}</DialogTitle>
          <DialogDescription>{t.settings.quickSettingsDesc}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:px-5 md:pb-5 space-y-5">
          <AppearanceControls compact />

          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">{t.settings.pwaTitle}</p>
            <p className="text-[11px] text-muted-foreground">{t.settings.pwaDesc}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-muted-foreground">
                {isInstalled
                  ? t.settings.pwaStandalone
                  : isInstallable
                    ? t.settings.pwaReady
                    : t.settings.pwaManual}
              </span>
              <PWAInstallButton />
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">{t.nav.toolsSystem}</p>
            <div className="grid grid-cols-1 gap-2 md:gap-1.5">
              <Button
                size="sm"
                variant="outline"
                asChild
                className="justify-between min-h-[42px] md:min-h-0"
                onClick={() => setOpen(false)}
              >
                <Link href="/settings">
                  <span className="flex items-center gap-2">
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.settings.openFullSettings}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                size="sm"
                variant="outline"
                asChild
                className="justify-between min-h-[42px] md:min-h-0"
                onClick={() => setOpen(false)}
              >
                <Link href="/settings/storage">
                  <span className="flex items-center gap-2">
                    <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.settings.storageTitle}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                size="sm"
                variant="outline"
                asChild
                className="justify-between min-h-[42px] md:min-h-0"
                onClick={() => setOpen(false)}
              >
                <Link href="/settings/providers">
                  <span className="flex items-center gap-2">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.settings.providersTitle}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
