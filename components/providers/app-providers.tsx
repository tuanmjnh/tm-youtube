'use client';

import * as React from 'react';
import { ThemeProvider } from 'next-themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ServiceWorkerRegistrar } from '@/components/shared/pwa-controls';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { ensureDefaultSeedData } from '@/storage/db/mediaDb';
import { reconcileInterruptedJobs } from '@/modules/downloader/transfer/transferManager';
import { usePreferencesStore } from '@/stores/preferences-store';

export function AppProviders({ children }: { children: React.ReactNode }) {
  const locale = usePreferencesStore((s) => s.locale);
  const accentColor = usePreferencesStore((s) => s.accentColor);
  const compactDensity = usePreferencesStore((s) => s.compactDensity);

  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            retry: 1,
          },
        },
      })
  );

  React.useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
    audioPlaybackService.init();
    void ensureDefaultSeedData();
    void reconcileInterruptedJobs();
  }, []);

  React.useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.accent = accentColor;
    root.dataset.density = compactDensity ? 'compact' : 'comfortable';
  }, [locale, accentColor, compactDensity]);

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={300}>
          {children}
          <ServiceWorkerRegistrar />
          <Toaster
            position="bottom-right"
            richColors
            closeButton
            toastOptions={{
              className: 'rounded-[8px] border border-border text-[13px]',
            }}
          />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
