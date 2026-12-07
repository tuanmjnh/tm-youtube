'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Bookmark, BookmarkCheck, ExternalLink, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Artwork } from '@/components/shared/artwork';
import { db } from '@/storage/db/mediaDb';
import {
  findCuratedVideo,
  OFFICIAL_CURATED_YOUTUBE_VIDEOS,
} from '@/modules/youtube/services/youtubeCatalog';
import { useT } from '@/stores/preferences-store';

export default function YouTubeWatchPage() {
  const params = useParams<{ videoId: string }>();
  const { t } = useT();
  const rawVideoId = decodeURIComponent(params.videoId || '');
  const safeVideoId = /^[a-zA-Z0-9_-]{4,64}$/.test(rawVideoId) ? rawVideoId : '';

  const curated = findCuratedVideo(safeVideoId);
  const [isBookmarked, setIsBookmarked] = React.useState(false);

  React.useEffect(() => {
    if (!safeVideoId) return;
    let active = true;
    db.youtubeBookmarks
      .where('videoId')
      .equals(safeVideoId)
      .first()
      .then((found) => {
        if (active) setIsBookmarked(Boolean(found));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [safeVideoId]);

  const toggleBookmark = async () => {
    if (!safeVideoId) return;
    const existing = await db.youtubeBookmarks.where('videoId').equals(safeVideoId).first();
    if (existing) {
      await db.youtubeBookmarks.delete(existing.id);
      setIsBookmarked(false);
      toast.success('Removed from YouTube watch links');
    } else {
      await db.youtubeBookmarks.put({
        id: `ytbm_${safeVideoId}`,
        videoId: safeVideoId,
        title: curated?.title || `YouTube Video (${safeVideoId})`,
        channelTitle: curated?.channelTitle || 'YouTube',
        channelId: curated?.channelId,
        thumbnailUrl: `https://i.ytimg.com/vi/${safeVideoId}/hqdefault.jpg`,
        durationLabel: curated?.durationLabel,
        addedAt: Date.now(),
      });
      setIsBookmarked(true);
      toast.success('Saved to YouTube watch links');
    }
  };

  if (!safeVideoId) {
    return (
      <div className="space-y-4">
        <Button size="sm" variant="outline" asChild>
          <Link href="/youtube">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.youtube.backToYoutube}</span>
          </Link>
        </Button>
        <Card>
          <CardHeader>
            <CardTitle>Invalid YouTube Video ID</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            The requested video identifier is invalid. Return to YouTube search to pick a video.
          </CardContent>
        </Card>
      </div>
    );
  }

  const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(safeVideoId)}?rel=0&modestbranding=1`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="outline" asChild>
          <Link href="/youtube">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.youtube.backToYoutube}</span>
          </Link>
        </Button>

        <div className="flex items-center gap-2">
          <Button size="sm" variant={isBookmarked ? 'secondary' : 'outline'} onClick={() => void toggleBookmark()}>
            {isBookmarked ? (
              <BookmarkCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            ) : (
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isBookmarked ? t.youtube.saved : t.youtube.saveLink}</span>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(safeVideoId)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{t.youtube.openInYoutube}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Official Visible YouTube Embedded Player (no glass overlays or extraction controls) */}
        <div className="lg:col-span-8 space-y-3">
          <div className="aspect-video w-full overflow-hidden rounded-[12px] border border-border bg-black">
            <iframe
              src={embedUrl}
              title={curated?.title || `YouTube video ${safeVideoId}`}
              className="h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>

          <div className="rounded-[12px] border border-border bg-card p-4 space-y-2">
            <h1 className="text-base md:text-lg font-semibold text-foreground">
              {curated?.title || `YouTube Video (${safeVideoId})`}
            </h1>
            <p className="text-xs text-muted-foreground">
              {curated?.channelTitle || 'Official YouTube Embedded Player'} · Video ID: {safeVideoId}
            </p>
            {curated?.description && (
              <p className="text-xs leading-relaxed text-muted-foreground pt-1">
                {curated.description}
              </p>
            )}
            <div className="mt-2 flex items-center gap-2 rounded-[6px] border border-border bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>{t.youtube.policyNotice}</span>
            </div>
          </div>
        </div>

        {/* Related Official YouTube Links */}
        <div className="lg:col-span-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">{t.youtube.moreVideos}</h2>
          <div className="space-y-2">
            {OFFICIAL_CURATED_YOUTUBE_VIDEOS.filter((v) => v.videoId !== safeVideoId).map((item) => (
              <Link
                key={item.videoId}
                href={`/youtube/watch/${encodeURIComponent(item.videoId)}`}
                className="flex items-start gap-2.5 rounded-[10px] border border-border bg-card p-2 hover:bg-accent/50 transition-colors"
              >
                <Artwork
                  src={item.thumbnailUrl}
                  alt={item.title}
                  kind="youtube"
                  aspectRatio="video"
                  className="w-28 rounded-[6px]"
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-xs font-medium text-foreground">{item.title}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{item.channelTitle}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
