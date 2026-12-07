'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { TRANSLATIONS, type AccentColorId, type Locale } from '@/lib/i18n';

interface PreferencesState {
  locale: Locale;
  accentColor: AccentColorId;
  compactDensity: boolean;
  setLocale: (locale: Locale) => void;
  setAccentColor: (accent: AccentColorId) => void;
  setCompactDensity: (compact: boolean) => void;
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      locale: 'vi',
      accentColor: 'cobalt',
      compactDensity: false,
      setLocale: (locale) => set({ locale }),
      setAccentColor: (accentColor) => set({ accentColor }),
      setCompactDensity: (compactDensity) => set({ compactDensity }),
    }),
    {
      name: 'tm-youtube-prefs',
      skipHydration: true,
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
