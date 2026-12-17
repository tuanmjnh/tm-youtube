'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { parseYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { useT } from '@/stores/preferences-store';

function ShareIngestInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useT();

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
    <div className="p-6 text-xs text-muted-foreground">{t.common.routingSharedLink}</div>
  );
}

export default function ShareIngestPage() {
  const { t } = useT();
  return (
    <React.Suspense
      fallback={<div className="p-6 text-xs text-muted-foreground">{t.common.processingSharedLink}</div>}
    >
      <ShareIngestInner />
    </React.Suspense>
  );
}
