import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'tm-youtube — Media Hub',
    short_name: 'TM YouTube',
    description:
      'Local-first PWA media hub combining official YouTube viewing, independent Music playback, and policy-aware OPFS downloads.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0f172a',
    theme_color: '#2563eb',
    icons: [
      {
        src: '/icons/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'YouTube Viewer',
        short_name: 'YouTube',
        url: '/youtube',
      },
      {
        name: 'Music Player',
        short_name: 'Music',
        url: '/music',
      },
      {
        name: 'Downloads',
        short_name: 'Downloads',
        url: '/downloads',
      },
    ],
    share_target: {
      action: '/share/ingest',
      method: 'GET',
      params: {
        title: 'title',
        text: 'text',
        url: 'url',
      },
    },
  };
}
