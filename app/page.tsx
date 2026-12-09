'use client';

import { YouTubeDiscovery } from '@/components/shared/youtube/youtube-discovery';
import {
  ContinueWatchingShelf,
  SavedYouTubeShelf,
} from '@/components/shared/youtube/youtube-home-shelves';

export default function HomePage() {
  return (
    <div className="space-y-5">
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
