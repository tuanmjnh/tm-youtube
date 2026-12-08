'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { TRANSLATIONS, type AccentColorId, type Locale } from '@/lib/i18n';

export type SidebarMode = 'full' | 'icon' | 'hidden';

interface PreferencesState {
  locale: Locale;
  accentColor: AccentColorId;
  compactDensity: boolean;
  sidebarMode: SidebarMode;
  cycleSidebarMode: () => void;
  setLocale: (locale: Locale) => void;
  setAccentColor: (accent: AccentColorId) => void;
  setCompactDensity: (compact: boolean) => void;
  setSidebarMode: (mode: SidebarMode) => void;
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      locale: 'vi',
      accentColor: 'cobalt',
      compactDensity: false,
      sidebarMode: 'full',
      cycleSidebarMode: () =>
        set((s) => ({
          sidebarMode: s.sidebarMode === 'full' ? 'icon' : s.sidebarMode === 'icon' ? 'hidden' : 'full',
        })),
      setLocale: (locale) => set({ locale }),
      setAccentColor: (accentColor) => set({ accentColor }),
      setCompactDensity: (compactDensity) => set({ compactDensity }),
      setSidebarMode: (sidebarMode) => set({ sidebarMode }),
    }),
    {
      name: 'tm-youtube-prefs',
      skipHydration: true,
      merge: (persistedState, currentState) => {
        const raw = (persistedState ?? {}) as Partial<PreferencesState>;
        const validLocale: Locale = raw.locale === 'en' || raw.locale === 'vi' ? raw.locale : currentState.locale;
        const validAccent: AccentColorId =
          raw.accentColor === 'cobalt' ||
          raw.accentColor === 'emerald' ||
          raw.accentColor === 'violet' ||
          raw.accentColor === 'rose' ||
          raw.accentColor === 'amber' ||
          raw.accentColor === 'graphite'
            ? raw.accentColor
            : currentState.accentColor;
        const validSidebarMode: SidebarMode =
          raw.sidebarMode === 'full' || raw.sidebarMode === 'icon' || raw.sidebarMode === 'hidden'
            ? raw.sidebarMode
            : currentState.sidebarMode;

        return {
          ...currentState,
          locale: validLocale,
          accentColor: validAccent,
          compactDensity: typeof raw.compactDensity === 'boolean' ? raw.compactDensity : currentState.compactDensity,
          sidebarMode: validSidebarMode,
        };
      },
    }
  )
);

export function useT() {
  const locale = usePreferencesStore((s) => s.locale);
  const setLocale = usePreferencesStore((s) => s.setLocale);
  return {
    locale,
    setLocale,
    t: TRANSLATIONS[locale],
  };
}
