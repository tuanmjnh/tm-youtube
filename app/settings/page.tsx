'use client';

import * as React from 'react';
import Link from 'next/link';
import { HardDrive, ShieldCheck, Smartphone, Waves } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AppearanceControls } from '@/components/shared/appearance-controls';
import { GoogleAccountCard } from '@/components/settings/google-account-card';
import { NativeCompanionCard } from '@/components/settings/native-companion-card';
import { PWAInstallButton, usePWAInstall } from '@/components/shared/pwa-controls';
import {
  getBackgroundAudioCapabilities,
  type BackgroundAudioCapabilities,
} from '@/modules/music/playback/backgroundAudioCapabilities';
import { useT } from '@/stores/preferences-store';

export default function SettingsPage() {
  const { isInstalled, isInstallable } = usePWAInstall();
  const { t } = useT();
  const capsRef = React.useRef<BackgroundAudioCapabilities | null>(null);
  const getCaps = React.useCallback(() => {
    capsRef.current ??= getBackgroundAudioCapabilities();
    return capsRef.current;
  }, []);
  // Server snapshot null keeps prerendered HTML stable; real caps appear after hydration.
  const audioCaps = React.useSyncExternalStore(
    () => () => undefined,
    getCaps,
    () => null
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
          {t.settings.title}
        </h1>
        <p className="mt-0.5 text-xs md:text-[13px] text-muted-foreground">
          {t.settings.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        <Card className="lg:col-span-6 xl:col-span-5">
          <CardHeader>
            <CardTitle>{t.settings.quickSettingsTitle}</CardTitle>
            <CardDescription>{t.settings.quickSettingsDesc}</CardDescription>
          </CardHeader>
          <CardContent>
            <AppearanceControls />
          </CardContent>
        </Card>

        <GoogleAccountCard className="lg:col-span-6 xl:col-span-7" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle>{t.settings.pwaTitle}</CardTitle>
            <CardDescription>{t.settings.pwaDesc}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
              <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isInstalled
                  ? t.settings.pwaStandalone
                  : isInstallable
                    ? t.settings.pwaReady
                    : t.settings.pwaManual}
              </span>
            </div>
            <PWAInstallButton />
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle>{t.settings.storageTitle}</CardTitle>
            <CardDescription>{t.settings.storageDesc}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" variant="outline" asChild>
              <Link href="/settings/storage">
                <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.settings.manageStorage}</span>
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between sm:col-span-2 lg:col-span-1">
          <CardHeader>
            <CardTitle>{t.settings.providersTitle}</CardTitle>
            <CardDescription>{t.settings.providersDesc}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" variant="outline" asChild>
              <Link href="/settings/providers">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.settings.viewProviders}</span>
              </Link>
            </Button>
          </CardContent>
        </Card>
        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle>{t.settings.backgroundAudioTitle}</CardTitle>
            <CardDescription>
              {audioCaps
                ? audioCaps.summary === 'full'
                  ? t.settings.backgroundAudioSupported
                  : audioCaps.summary === 'limited'
                    ? t.settings.backgroundAudioLimited
                    : t.settings.backgroundAudioUnsupported
                : '…'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2 text-xs text-muted-foreground">
            <Waves className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {audioCaps?.mediaSession
                ? t.settings.mediaControlsAvailable
                : audioCaps
                  ? t.settings.mediaControlsUnavailable
                  : '…'}
            </span>
          </CardContent>
        </Card>
      </div>

      <NativeCompanionCard />
    </div>
  );
}
