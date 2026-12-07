'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';

function ShareIngestInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  React.useEffect(() => {
    const rawUrl = searchParams.get('url') || searchParams.get('text') || '';
    const match = rawUrl.match(/https?:\/\/\S+/i);
    const extracted = match ? match[0] : rawUrl.trim();

    if (!extracted) {
      router.replace('/');
      return;
    }

    const yt = parseYouTubeUrl(extracted);
    if (yt?.videoId) {
      router.replace(`/youtube/watch/${encodeURIComponent(yt.videoId)}`);
      return;
    }

    router.replace(`/downloads?url=${encodeURIComponent(extracted)}`);
  }, [router, searchParams]);

  return (
    <div className="p-6 text-xs text-muted-foreground">
      Routing shared media link...
    </div>
  );
}

export default function ShareIngestPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Processing shared link...</div>}>
      <ShareIngestInner />
    </React.Suspense>
  );
}
