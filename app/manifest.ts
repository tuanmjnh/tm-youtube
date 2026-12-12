import type { MetadataRoute } from 'next';

// The manifest is constant, so it can also be prerendered by the Android static export.
export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'tm-youtube — Media Hub',
    short_name: 'TM YouTube',
    description:
      'Local-first PWA media hub: browse and watch YouTube, listen to audio in-app, and download permitted media into OPFS.',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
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
        name: 'YouTube Feed',
        short_name: 'YouTube',
        url: '/',
      },
      {
        name: 'Library',
        short_name: 'Library',
        url: '/library',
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
