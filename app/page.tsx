'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { YouTubeDiscovery } from '@/components/shared/youtube/youtube-discovery';
import { YouTubeTheater } from '@/components/shared/youtube/youtube-theater';
import {
  ContinueWatchingShelf,
  SavedYouTubeShelf,
} from '@/components/shared/youtube/youtube-home-shelves';

function HomeInner() {
  const searchParams = useSearchParams();
  const videoId = searchParams.get('v') ?? '';
  const valid = /^[a-zA-Z0-9_-]{4,64}$/.test(videoId);

  return (
    <div className="space-y-5">
      {valid && <YouTubeTheater key={videoId} videoId={videoId} />}
      <YouTubeDiscovery
        leading={
          <>
            <ContinueWatchingShelf />
            <SavedYouTubeShelf />
          </>
        }
      />
    </div>
  );
}

export default function HomePage() {
  return (
    <React.Suspense fallback={null}>
      <HomeInner />
    </React.Suspense>
  );
}
