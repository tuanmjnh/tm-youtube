'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Download,
  FolderOpen,
  HardDrive,
  Home,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Youtube,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/shared/icon-button';
import { OfflineIndicator, PWAInstallButton } from '@/components/shared/pwa-controls';
import { CommandPalette } from '@/components/shared/command-palette';
import { SettingsSlideover } from '@/components/shared/settings-slideover';
import { GlobalAudioPlayer } from '@/components/media/global-audio-player';
import { usePreferencesStore, useT } from '@/stores/preferences-store';
import { useUiStore } from '@/stores/ui-store';

function isRouteActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setCommandOpen = useUiStore((s) => s.setCommandOpen);
  const setSettingsSlideoverOpen = useUiStore((s) => s.setSettingsSlideoverOpen);
  const compactDensity = usePreferencesStore((s) => s.compactDensity);
  const { t } = useT();

  const primaryNav = [
    { href: '/', label: t.nav.home, icon: Home },
    { href: '/youtube', label: t.nav.youtube, icon: Youtube },
    { href: '/music', label: t.nav.music, icon: Music },
    { href: '/downloads', label: t.nav.downloads, icon: Download },
    { href: '/library', label: t.nav.library, icon: FolderOpen },
  ];

  const secondaryNav = [
    { href: '/music/podcasts', label: t.nav.podcasts, icon: Radio },
    { href: '/settings/storage', label: t.nav.storage, icon: HardDrive },
    { href: '/settings/providers', label: t.nav.providers, icon: ShieldCheck },
    { href: '/settings', label: t.nav.settings, icon: Settings },
  ];

  return (
    <div className="app-viewport bg-background text-foreground">
      <CommandPalette />
      <SettingsSlideover />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Desktop & Landscape Tablet Collapsible Sidebar */}
        <aside
          aria-label="Primary sidebar navigation"
          className={cn(
            'hidden md:flex flex-col shrink-0 border-r border-border bg-card/60 transition-[width] duration-150 min-h-0',
            sidebarCollapsed ? 'w-16' : 'w-56 lg:w-60'
          )}
        >
          <div className="flex h-13 shrink-0 items-center justify-between border-b border-border px-3">
            <Link
              href="/"
              className={cn(
                'flex items-center gap-2 font-semibold tracking-tight text-foreground whitespace-nowrap shrink-0',
                sidebarCollapsed && 'justify-center w-full'
              )}
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-primary text-primary-foreground shrink-0">
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </span>
              {!sidebarCollapsed && <span className="text-[15px]">tm-youtube</span>}
            </Link>
            {!sidebarCollapsed && (
              <IconButton
                icon={PanelLeftClose}
                label={t.header.collapseSidebar}
                tooltip={t.header.collapseSidebar}
                size="icon-sm"
                onClick={toggleSidebar}
              />
            )}
          </div>

          <nav className="flex-1 min-h-0 overflow-y-auto px-2 py-3 space-y-5">
            <div className="space-y-0.5">
              {!sidebarCollapsed && (
                <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">
                  {t.nav.workspace}
                </p>
              )}
              {primaryNav.map((item) => {
                const Icon = item.icon;
                const active = isRouteActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap',
                      sidebarCollapsed && 'justify-center px-0',
                      active
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                    )}
                  >
                    <Icon className={cn('h-4 w-4 shrink-0', active && 'text-primary')} aria-hidden="true" />
                    {!sidebarCollapsed && <span>{item.label}</span>}
                  </Link>
                );
              })}
            </div>

            <div className="space-y-0.5">
              {!sidebarCollapsed && (
                <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">
                  {t.nav.toolsSystem}
                </p>
              )}
              {secondaryNav.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/settings'
                    ? pathname === '/settings'
                    : isRouteActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap',
                      sidebarCollapsed && 'justify-center px-0',
                      active
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                    )}
                  >
                    <Icon className={cn('h-4 w-4 shrink-0', active && 'text-primary')} aria-hidden="true" />
                    {!sidebarCollapsed && <span>{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </nav>

          {sidebarCollapsed && (
            <div className="shrink-0 border-t border-border p-2 flex justify-center">
              <IconButton
                icon={PanelLeftOpen}
                label={t.header.expandSidebar}
                tooltip={t.header.expandSidebar}
                size="icon-sm"
                onClick={toggleSidebar}
              />
            </div>
          )}
        </aside>

        {/* Right Content Column: min-h-0 ensures internal scroll container fills height cleanly */}
        <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
          <header className="glass-header z-20 flex h-12 md:h-13 shrink-0 items-center justify-between gap-3 px-4 md:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link
                href="/"
                className="flex md:hidden items-center gap-2 font-semibold tracking-tight text-foreground whitespace-nowrap shrink-0"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-primary text-primary-foreground">
                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                </span>
                <span className="text-sm">tm-youtube</span>
              </Link>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setCommandOpen(true)}
                className="hidden sm:inline-flex w-56 lg:w-72 justify-between text-muted-foreground dark:text-white font-normal"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t.header.searchPlaceholder}</span>
                </span>
                <kbd className="rounded-[4px] border border-border bg-muted px-1 py-0.5 font-mono text-[10px] text-foreground dark:text-white">
                  ⌘K
                </kbd>
              </Button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <OfflineIndicator />
              <div className="sm:hidden">
                <IconButton
                  icon={Search}
                  label={t.header.searchPlaceholder}
                  size="icon-sm"
                  onClick={() => setCommandOpen(true)}
                />
              </div>
              <PWAInstallButton />
              <IconButton
                icon={SlidersHorizontal}
                label={t.header.quickSettings}
                tooltip={t.header.quickSettings}
                size="icon-sm"
                variant="outline"
                onClick={() => setSettingsSlideoverOpen(true)}
              />
            </div>
          </header>

          {/* Main scrollable viewport optimized with min-h-0 */}
          <main className="scroll-region">
            <div
              className={cn(
                'mx-auto w-full max-w-[1440px]',
                compactDensity ? 'px-3 py-3 md:px-4 md:py-4' : 'px-4 py-4 md:px-6 md:py-5'
              )}
            >
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Persistent Music Mini-Player (Independent of YouTube) */}
      <GlobalAudioPlayer />

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="glass-surface md:hidden z-30 shrink-0 border-x-0 border-b-0 mobile-dock-safe"
      >
        <div className="grid grid-cols-5 h-13 items-center">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium transition-colors min-h-[44px]',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
