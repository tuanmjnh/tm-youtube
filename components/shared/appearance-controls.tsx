'use client';

import * as React from 'react';
import { Check, EyeOff, Languages, Monitor, Moon, Palette, PanelLeft, PanelLeftClose, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ACCENT_COLORS } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { usePreferencesStore, useT, type SidebarMode } from '@/stores/preferences-store';

const emptySubscribe = () => () => {};

export function AppearanceControls({ compact = false }: { compact?: boolean }) {
  const { theme = 'system', setTheme } = useTheme();
  const { locale, setLocale, t } = useT();
  const accentColor = usePreferencesStore((s) => s.accentColor);
  const setAccentColor = usePreferencesStore((s) => s.setAccentColor);
  const compactDensity = usePreferencesStore((s) => s.compactDensity);
  const setCompactDensity = usePreferencesStore((s) => s.setCompactDensity);
  const sidebarMode = usePreferencesStore((s) => s.sidebarMode);
  const setSidebarMode = usePreferencesStore((s) => s.setSidebarMode);

  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  return (
    <div className={cn('space-y-4', compact && 'space-y-3.5')}>
      {/* Language i18n EN / VI */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Languages className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>{t.settings.languageTitle}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">{t.settings.languageDesc}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            size="sm"
            variant={locale === 'en' ? 'default' : 'outline'}
            onClick={() => setLocale('en')}
            className="justify-between min-h-[40px] md:min-h-0"
          >
            <span>English (EN)</span>
            {locale === 'en' && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          </Button>
          <Button
            size="sm"
            variant={locale === 'vi' ? 'default' : 'outline'}
            onClick={() => setLocale('vi')}
            className="justify-between min-h-[40px] md:min-h-0"
          >
            <span>Tiếng Việt (VI)</span>
            {locale === 'vi' && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          </Button>
        </div>
      </div>

      {/* Theme Mode: Light / Dark / System */}
      <div className="space-y-2 border-t border-border pt-3">
        <p className="text-xs font-semibold text-foreground">{t.settings.appearanceTitle}</p>
        <p className="text-[11px] text-muted-foreground">{t.settings.appearanceDesc}</p>
        <div className="grid grid-cols-3 gap-2">
          <Button
            size="sm"
            variant={mounted && theme === 'light' ? 'default' : 'outline'}
            onClick={() => setTheme('light')}
            className="min-h-[40px] md:min-h-0"
          >
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.settings.light}</span>
          </Button>
          <Button
            size="sm"
            variant={mounted && theme === 'dark' ? 'default' : 'outline'}
            onClick={() => setTheme('dark')}
            className="min-h-[40px] md:min-h-0"
          >
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.settings.dark}</span>
          </Button>
          <Button
            size="sm"
            variant={mounted && theme === 'system' ? 'default' : 'outline'}
            onClick={() => setTheme('system')}
            className="min-h-[40px] md:min-h-0"
          >
            <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.settings.system}</span>
          </Button>
        </div>
      </div>

      {/* App Accent Color Picker */}
      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Palette className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>{t.settings.accentTitle}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">{t.settings.accentDesc}</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ACCENT_COLORS.map((item) => {
            const active = accentColor === item.id;
            return (
              <Button
                key={item.id}
                size="sm"
                variant={active ? 'secondary' : 'outline'}
                onClick={() => setAccentColor(item.id)}
                className={cn(
                  'justify-start gap-2 min-h-[40px] md:min-h-0',
                  active && 'border-primary/60 ring-1 ring-primary/40'
                )}
              >
                <span
                  className="h-3 w-3 rounded-[4px] shrink-0 border border-black/10 dark:border-white/20"
                  style={{ backgroundColor: item.swatchHex }}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label[locale]}</span>
                {active && <Check className="ml-auto h-3 w-3 text-primary" aria-hidden="true" />}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Desktop / Tablet Sidebar Navigation Mode: Full / Icon / Hidden */}
      <div className="hidden md:block space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <PanelLeft className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>{t.settings.sidebarModeTitle}</span>
          </div>
          <span className="text-[11px] text-muted-foreground">{t.settings.sidebarDesktopOnly}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">{t.settings.sidebarModeDesc}</p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'full', label: t.settings.sidebarFull, icon: PanelLeft },
              { id: 'icon', label: t.settings.sidebarIcon, icon: PanelLeftClose },
              { id: 'hidden', label: t.settings.sidebarHidden, icon: EyeOff },
            ] as { id: SidebarMode; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((item) => {
            const Icon = item.icon;
            const active = sidebarMode === item.id;
            return (
              <Button
                key={item.id}
                size="sm"
                variant={active ? 'default' : 'outline'}
                onClick={() => setSidebarMode(item.id)}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </Button>
            );
          })}
        </div>
      </div>

      {/* Density Toggle */}
      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">{t.settings.densityTitle}</p>
          <p className="text-[11px] text-muted-foreground">{t.settings.densityDesc}</p>
        </div>
        <Switch
          checked={compactDensity}
          onCheckedChange={setCompactDensity}
          aria-label={t.settings.compactDensity}
        />
      </div>
    </div>
  );
}
