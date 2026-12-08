import type { Metadata, Viewport } from 'next';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './globals.css';
import { AppProviders } from '@/components/providers/app-providers';
import { AppShell } from '@/components/app-shell/app-shell';
import packageJson from '@/package.json';

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1118' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'tm-youtube — Media Hub & PWA',
  description:
    'Local-first PWA media hub combining official YouTube viewing, independent Music & Podcast playback, and policy-aware OPFS media downloads.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'TM YouTube',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icons/apple-touch-icon.png',
  },
  openGraph: {
    title: 'tm-youtube — Media Hub & PWA',
    description:
      'Local-first PWA media hub combining official YouTube viewing, independent Music & Podcast playback, and policy-aware OPFS media downloads.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'tm-youtube — Media Hub & PWA',
    description:
      'Local-first PWA media hub combining official YouTube viewing, independent Music & Podcast playback, and policy-aware OPFS media downloads.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <AppProviders>
          <AppShell appVersion={packageJson.version}>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
