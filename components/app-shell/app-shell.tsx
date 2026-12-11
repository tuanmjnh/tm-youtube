"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Download,
  FolderOpen,
  HardDrive,
  Home,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { IconButton } from "@/components/shared/icon-button";
import { OfflineIndicator } from "@/components/shared/pwa-controls";
import { CommandPalette } from "@/components/shared/command-palette";
import { SettingsSlideover } from "@/components/shared/settings-slideover";
import { AccountModal } from "@/components/shared/account-modal";
import { GlobalAudioPlayer } from "@/components/media/global-audio-player";
import { StandaloneVideoModal } from "@/modules/video/components/standalone-video-modal";
import { PlayerHost } from "@/components/player/player-host";
import { useGoogleAccountStore } from "@/stores/google-account-store";
import { usePreferencesStore, useT } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

function VideoModalHost() {
  const target = useUiStore((s) => s.videoModalTarget);
  const closeVideoModal = useUiStore((s) => s.closeVideoModal);
  return <StandaloneVideoModal target={target} onClose={closeVideoModal} />;
}

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// Tablet landscape has no room for the labelled sidebar, so it degrades to the icon rail.
const TABLET_RAIL_MEDIA_QUERY = "(min-width: 768px) and (max-width: 1023px)";

function subscribeTabletRail(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia(TABLET_RAIL_MEDIA_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function getTabletRailSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(TABLET_RAIL_MEDIA_QUERY).matches;
}

export function AppShell({
  children,
  appVersion = "0.1.0",
}: {
  children: React.ReactNode;
  appVersion?: string;
}) {
  const pathname = usePathname();
  const storedSidebarMode = usePreferencesStore((s) => s.sidebarMode);
  const setSidebarMode = usePreferencesStore((s) => s.setSidebarMode);
  const cycleSidebarMode = usePreferencesStore((s) => s.cycleSidebarMode);
  const setCommandOpen = useUiStore((s) => s.setCommandOpen);
  const setSettingsSlideoverOpen = useUiStore(
    (s) => s.setSettingsSlideoverOpen,
  );
  const setAccountModalOpen = useUiStore((s) => s.setAccountModalOpen);
  const compactDensity = usePreferencesStore((s) => s.compactDensity);
  const accountProfile = useGoogleAccountStore((s) => s.profile);
  const accountStatus = useGoogleAccountStore((s) => s.status);
  const hasInMemoryToken = useGoogleAccountStore((s) => s.hasInMemoryToken);
  const [failedHeaderAvatarUrl, setFailedHeaderAvatarUrl] = React.useState<
    string | null
  >(null);
  const headerAvatarFailed = Boolean(
    accountProfile?.pictureUrl &&
      failedHeaderAvatarUrl === accountProfile.pictureUrl,
  );
  const { t } = useT();
  const [legalDialog, setLegalDialog] = React.useState<
    "privacy" | "terms" | null
  >(null);

  const isTabletRailViewport = React.useSyncExternalStore(
    subscribeTabletRail,
    getTabletRailSnapshot,
    () => false,
  );
  const sidebarMode =
    isTabletRailViewport && storedSidebarMode === "full"
      ? "icon"
      : storedSidebarMode;
  const isIconMode = sidebarMode === "icon";
  const isHiddenMode = sidebarMode === "hidden";

  const handleSidebarToggle = React.useCallback(() => {
    if (isTabletRailViewport) {
      setSidebarMode(isIconMode ? "hidden" : "full");
      return;
    }
    cycleSidebarMode();
  }, [cycleSidebarMode, isIconMode, isTabletRailViewport, setSidebarMode]);

  // Ctrl/⌘+B cycles the 3 sidebar modes, matching tm-admin.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "b") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      )
        return;
      e.preventDefault();
      handleSidebarToggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSidebarToggle]);

  const primaryNav = [
    { href: "/", label: t.nav.home, icon: Home },
    { href: "/downloads", label: t.nav.downloads, icon: Download },
    { href: "/library", label: t.nav.library, icon: FolderOpen },
  ];

  const secondaryNav = [
    { href: "/workspace", label: t.nav.dashboard, icon: LayoutGrid },
    { href: "/settings/storage", label: t.nav.storage, icon: HardDrive },
    { href: "/settings/providers", label: t.nav.providers, icon: ShieldCheck },
    { href: "/settings", label: t.nav.settings, icon: Settings },
  ];

  const mobileNav = [
    { href: "/", label: t.nav.home, ariaLabel: t.nav.home, icon: Home },
    { href: "/downloads", label: t.nav.downloads, ariaLabel: t.nav.downloads, icon: Download },
    { href: "/library", label: t.nav.library, ariaLabel: t.nav.library, icon: FolderOpen },
    {
      href: "/workspace",
      label: t.nav.mobileDashboard,
      ariaLabel: t.nav.dashboard,
      icon: LayoutGrid,
    },
    { href: "/settings", label: t.nav.settings, ariaLabel: t.nav.settings, icon: Settings },
  ];

  const renderNavLink = (
    item: {
      href: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
    },
    active: boolean,
  ) => {
    const Icon = item.icon;
    const link = (
      <Link
        key={item.href}
        href={item.href}
        aria-label={isIconMode ? item.label : undefined}
        className={cn(
          "flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap",
          isIconMode && "justify-center px-0",
          active
            ? "bg-accent text-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <Icon
          className={cn("h-4 w-4 shrink-0", active && "text-primary")}
          aria-hidden="true"
        />
        {!isIconMode && <span>{item.label}</span>}
      </Link>
    );

    if (!isIconMode) return link;

    return (
      <Tooltip key={item.href}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{item.label}</TooltipContent>
      </Tooltip>
    );
  };

  return (
    <div className="app-viewport bg-background text-foreground">
      <CommandPalette />
      <SettingsSlideover />
      <AccountModal />

      {/* Privacy & Terms Dialog triggered from sidebar footer */}
      <Dialog
        open={legalDialog !== null}
        onOpenChange={(open) => !open && setLegalDialog(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {legalDialog === "privacy"
                ? t.sidebarFooter.privacyTitle
                : t.sidebarFooter.termsTitle}
            </DialogTitle>
            <DialogDescription className="pt-2 text-[13px] leading-relaxed">
              {legalDialog === "privacy"
                ? t.sidebarFooter.privacyBody
                : t.sidebarFooter.termsBody}
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Desktop & Landscape Tablet 3-Mode Sidebar (full / icon / hidden) */}
        {!isHiddenMode && (
          <aside
            aria-label="Primary sidebar navigation"
            className={cn(
              "hidden md:flex flex-col shrink-0 border-r border-border bg-card/60 transition-[width] duration-150 min-h-0",
              isIconMode ? "w-16" : "w-56 lg:w-60",
            )}
          >
            <div
              className={cn(
                "flex h-13 shrink-0 items-center border-b border-border px-3",
                isIconMode ? "justify-center px-2" : "justify-between",
              )}
            >
              {isIconMode ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={handleSidebarToggle}
                      aria-label={t.header.hideSidebar}
                      className="flex h-8 w-8 items-center justify-center rounded-[6px] hover:bg-accent/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-primary text-primary-foreground shrink-0">
                        <Play
                          className="h-3.5 w-3.5 fill-current"
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {t.header.hideSidebar}
                  </TooltipContent>
                </Tooltip>
              ) : (
                <>
                  <Link
                    href="/"
                    className="flex items-center gap-2 font-semibold tracking-tight text-foreground whitespace-nowrap shrink-0"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-primary text-primary-foreground shrink-0">
                      <Play
                        className="h-3.5 w-3.5 fill-current"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="text-[15px]">TM Youtube</span>
                  </Link>
                  <IconButton
                    icon={PanelLeftClose}
                    label={t.header.collapseSidebar}
                    tooltip={t.header.collapseSidebar}
                    size="icon-sm"
                    onClick={handleSidebarToggle}
                  />
                </>
              )}
            </div>

            <nav className="flex-1 min-h-0 overflow-y-auto px-2 py-3 space-y-5">
              <div className="space-y-0.5">
                {!isIconMode && (
                  <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">
                    {t.nav.workspace}
                  </p>
                )}
                {primaryNav.map((item) =>
                  renderNavLink(item, isRouteActive(pathname, item.href)),
                )}
              </div>

              <div className="space-y-0.5">
                {!isIconMode && (
                  <p className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">
                    {t.nav.toolsSystem}
                  </p>
                )}
                {secondaryNav.map((item) =>
                  renderNavLink(
                    item,
                    item.href === "/settings"
                      ? pathname === "/settings"
                      : isRouteActive(pathname, item.href),
                  ),
                )}
              </div>
            </nav>

            {/* Sidebar Footer: Privacy · Terms + Version (rail mode shows icon buttons, like tm-admin) */}
            <div
              className={cn(
                "shrink-0 border-t border-border text-center",
                isIconMode ? "px-2 py-2.5" : "px-3 py-2.5 space-y-1",
              )}
            >
              {isIconMode ? (
                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setLegalDialog("privacy")}
                          aria-label={t.sidebarFooter.privacyTitle}
                          className="flex h-7 w-[26px] items-center justify-center rounded-[6px] border border-border bg-muted/50 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        >
                          <ShieldCheck
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">
                        {t.sidebarFooter.privacyTitle}
                      </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setLegalDialog("terms")}
                          aria-label={t.sidebarFooter.termsTitle}
                          className="flex h-7 w-[26px] items-center justify-center rounded-[6px] border border-border bg-muted/50 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        >
                          <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">
                        {t.sidebarFooter.termsTitle}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default font-mono text-[10px] tabular-nums text-muted-foreground/80 leading-none">
                        v{appVersion}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="right">v{appVersion}</TooltipContent>
                  </Tooltip>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => setLegalDialog("privacy")}
                      className="hover:text-foreground transition-colors cursor-pointer"
                    >
                      {t.sidebarFooter.privacy}
                    </button>
                    <span aria-hidden="true">·</span>
                    <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => setLegalDialog("terms")}
                      className="hover:text-foreground transition-colors cursor-pointer"
                    >
                      {t.sidebarFooter.terms}
                    </button>
                  </div>
                  <p className="font-mono tabular-nums text-muted-foreground/80 leading-none text-[11px]">
                    v{appVersion}
                  </p>
                </>
              )}
            </div>
          </aside>
        )}

        {/* Right Content Column: min-h-0 ensures internal scroll container fills height cleanly */}
        <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
          <header className="glass-header pwa-header z-20 flex min-h-13 md:min-h-13 shrink-0 items-center justify-between gap-2 sm:gap-3 md:px-6 2xl:px-8">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              {isHiddenMode && (
                <IconButton
                  icon={PanelLeftOpen}
                  label={t.header.showSidebar}
                  tooltip={t.header.showSidebar}
                  size="icon-sm"
                  variant="outline"
                  onClick={() => setSidebarMode("full")}
                  className="hidden md:inline-flex shrink-0"
                />
              )}

              <Link
                href="/"
                className="flex md:hidden items-center gap-2 font-semibold tracking-tight text-foreground whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-primary text-primary-foreground shrink-0">
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                </span>
                <span className="text-[15px]">TM Youtube</span>
              </Link>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setCommandOpen(true)}
                className="hidden sm:inline-flex w-52 md:w-64 lg:w-80 xl:w-96 justify-between text-muted-foreground dark:text-white font-normal"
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

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <OfflineIndicator />
              <div className="sm:hidden">
                <IconButton
                  icon={Search}
                  label={t.header.searchPlaceholder}
                  size="icon"
                  variant="outline"
                  className="h-9 w-9"
                  onClick={() => setCommandOpen(true)}
                />
              </div>
              <IconButton
                icon={SlidersHorizontal}
                label={t.header.quickSettings}
                tooltip={t.header.quickSettings}
                size="icon-sm"
                variant="outline"
                className="h-9 w-9 md:h-7.5 md:w-7.5"
                onClick={() => setSettingsSlideoverOpen(true)}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label={accountProfile?.name || accountProfile?.email || t.header.account}
                    onClick={() => setAccountModalOpen(true)}
                    className="relative shrink-0 h-9 w-9 md:h-7.5 md:w-7.5"
                  >
                    {accountProfile?.pictureUrl && !headerAvatarFailed ? (
                      <Image
                        src={accountProfile.pictureUrl}
                        alt={accountProfile.name || accountProfile.email || t.header.account}
                        width={22}
                        height={22}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedHeaderAvatarUrl(accountProfile.pictureUrl ?? null)
                        }
                        className="h-[22px] w-[22px] rounded-full object-cover"
                      />
                    ) : (
                      <UserCircle2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    {accountProfile && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-background",
                          accountStatus === "youtube-authorized" && hasInMemoryToken
                            ? "bg-success"
                            : "bg-warning",
                        )}
                      />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {accountProfile?.name || accountProfile?.email || t.header.account}
                </TooltipContent>
              </Tooltip>
            </div>
          </header>

          {/* Player surface stays mounted across route changes; hidden unless a video source plays. */}
          <main className="scroll-region">
            <div
              className={cn(
                "mx-auto w-full max-w-[1440px] 2xl:max-w-[1840px]",
                compactDensity
                  ? "px-3 py-3 sm:px-4 md:px-5 md:py-4 2xl:px-7"
                  : "px-3.5 py-3.5 sm:px-4 md:px-6 md:py-5 2xl:px-8",
              )}
            >
              <PlayerHost />
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Persistent Music Mini-Player (Independent of YouTube) */}
      <GlobalAudioPlayer />
      <VideoModalHost />

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="glass-surface md:hidden z-30 shrink-0 border-x-0 border-b-0 mobile-dock-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center px-1">
          {mobileNav.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.ariaLabel}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 rounded-[8px] py-1 text-[10px] font-medium leading-tight transition-colors min-h-[44px]",
                  active
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full px-0.5">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
