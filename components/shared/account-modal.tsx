'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GoogleAccountPanel } from '@/components/settings/google-account-card';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUiStore } from '@/stores/ui-store';
import { useT } from '@/stores/preferences-store';

export function AccountModal() {
  const isMobile = useIsMobile();
  const open = useUiStore((s) => s.accountModalOpen);
  const setOpen = useUiStore((s) => s.setAccountModalOpen);
  const { t } = useT();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent side={isMobile ? 'bottom' : 'center'} className="md:max-w-xl">
        <DialogHeader className="border-b border-border pb-3">
          <DialogTitle>{t.google.settingsCardTitle}</DialogTitle>
          <DialogDescription>{t.google.settingsCardDesc}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto pt-4 pr-1 pb-2">
          <GoogleAccountPanel />
        </div>
      </DialogContent>
    </Dialog>
  );
}
