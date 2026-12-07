'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Play, Plus, Radio, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Artwork } from '@/components/shared/artwork';
import { EmptyState } from '@/components/shared/empty-state';
import { IconButton } from '@/components/shared/icon-button';
import {
  db,
  savePodcastEpisodeTrack,
  type PodcastFeedRecord,
} from '@/storage/db/mediaDb';
import { audioPlaybackService } from '@/modules/music/playback/audioPlaybackService';
import { createDownloadJob, startDownload } from '@/modules/downloader/transfer/transferManager';
import { isYouTubeUrl } from '@/modules/youtube/policies/youtubePolicyGuard';
import { formatBytes, hashStringId } from '@/lib/formatters';
import { useT } from '@/stores/preferences-store';

interface FeedEpisode {
  id: string;
  title: string;
  enclosureUrl: string;
  mimeType?: string;
  lengthBytes?: number;
}

export default function PodcastsPage() {
  const { t } = useT();
  const [feedUrl, setFeedUrl] = React.useState('');
  const [loadingFeed, setLoadingFeed] = React.useState(false);
  const [savedFeeds, setSavedFeeds] = React.useState<PodcastFeedRecord[]>([]);
  const [activeFeedUrl, setActiveFeedUrl] = React.useState('');
  const [activeFeedTitle, setActiveFeedTitle] = React.useState('');
  const [activeFeedAuthor, setActiveFeedAuthor] = React.useState('');
  const [activeFeedArtwork, setActiveFeedArtwork] = React.useState<string | undefined>();
  const [episodes, setEpisodes] = React.useState<FeedEpisode[]>([]);

  const loadFeeds = React.useCallback(async () => {
    const list = await db.podcastFeeds.orderBy('updatedAt').reverse().toArray();
    setSavedFeeds(list);
  }, []);

  React.useEffect(() => {
    let active = true;
    db.podcastFeeds
      .orderBy('updatedAt')
      .reverse()
      .toArray()
      .then((list) => {
        if (active) setSavedFeeds(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const inspectFeed = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    if (isYouTubeUrl(trimmed)) {
      toast.error('YouTube URLs cannot be imported as podcast feeds.');
      return;
    }

    setLoadingFeed(true);
    try {
      const res = await fetch(`/api/feeds/inspect?url=${encodeURIComponent(trimmed)}`);
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to inspect RSS feed');
      }

      setActiveFeedUrl(trimmed);
      setActiveFeedTitle(payload.title);
      setActiveFeedAuthor(payload.author || '');
      setActiveFeedArtwork(payload.artworkUrl);
      setEpisodes(payload.episodes || []);

      await db.podcastFeeds.put({
        id: `pod_${hashStringId(trimmed)}`,
        feedUrl: trimmed,
        title: payload.title,
        author: payload.author,
        artworkUrl: payload.artworkUrl,
        episodeCount: (payload.episodes || []).length,
        updatedAt: Date.now(),
      });
      await loadFeeds();
      toast.success(`Loaded ${(payload.episodes || []).length} episodes`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to parse RSS feed');
    } finally {
      setLoadingFeed(false);
    }
  };

  const playEpisode = async (ep: FeedEpisode) => {
    const feedKey = hashStringId(activeFeedUrl || activeFeedTitle || 'podcast');
    const track = await savePodcastEpisodeTrack({
      id: `${feedKey}_${hashStringId(ep.id)}`,
      title: ep.title,
      artist: activeFeedAuthor || activeFeedTitle || 'Podcast',
      artworkUrl: activeFeedArtwork,
      mimeType: ep.mimeType,
      enclosureUrl: ep.enclosureUrl,
      lengthBytes: ep.lengthBytes,
    });
    await audioPlaybackService.playTrack(track);
  };

  const downloadEpisode = async (ep: FeedEpisode) => {
    try {
      const job = await createDownloadJob(
        {
          id: `pod_${Date.now()}`,
          providerId: 'rss-podcast',
          canonicalUrl: ep.enclosureUrl,
          title: ep.title,
          creator: activeFeedAuthor || activeFeedTitle,
          mediaType: 'audio',
          transport: 'progressive',
          formats: [],
          capabilities: {
            canPlay: true,
            canDownload: true,
            canResume: true,
            requiresMux: false,
            requiresProxy: false,
            requiresHelper: false,
          },
          policy: { status: 'allowed', code: 'ALLOWED' },
        },
        {
          id: ep.id,
          label: 'Podcast Enclosure',
          container: ep.mimeType?.includes('mp4') ? 'm4a' : 'mp3',
          fileSizeBytes: ep.lengthBytes,
          isMuxed: true,
          directUrl: ep.enclosureUrl,
          requiresMux: false,
          mimeType: ep.mimeType || 'audio/mpeg',
        }
      );
      await startDownload(job.id);
      toast.success(`Started downloading "${ep.title}" to OPFS`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start download');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Button size="sm" variant="outline" asChild>
            <Link href="/music">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.nav.music}</span>
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">{t.nav.podcasts} &amp; RSS</h1>
          </div>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void inspectFeed(feedUrl);
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <Input
          value={feedUrl}
          onChange={(e) => setFeedUrl(e.target.value)}
          placeholder={t.podcasts.placeholder}
          aria-label="Podcast RSS feed URL"
        />
        <Button type="submit" disabled={loadingFeed}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{loadingFeed ? t.podcasts.loading : t.podcasts.loadFeed}</span>
        </Button>
      </form>

      {savedFeeds.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {savedFeeds.map((feed) => (
            <div
              key={feed.id}
              className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-card p-2.5"
            >
              <button
                type="button"
                onClick={() => {
                  setFeedUrl(feed.feedUrl);
                  void inspectFeed(feed.feedUrl);
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
              >
                <Artwork src={feed.artworkUrl} alt={feed.title} kind="podcast" size="xs" />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-foreground">{feed.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {feed.episodeCount} {t.podcasts.episodesLabel}
                    </p>
                  </div>
                </button>
                <IconButton
                  icon={Trash2}
                  label={`Remove ${feed.title}`}
                  size="icon-sm"
                  onClick={async () => {
                    await db.podcastFeeds.delete(feed.id);
                    await loadFeeds();
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {episodes.length === 0 ? (
          <EmptyState
            icon={Radio}
            title={t.podcasts.emptyTitle}
            description={t.podcasts.emptyDesc}
          />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>{activeFeedTitle}</CardTitle>
              <CardDescription>{activeFeedAuthor} · {episodes.length} {t.podcasts.episodesLabel}</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border">
              {episodes.map((ep) => (
                <div key={ep.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">{ep.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {ep.mimeType || 'audio/mpeg'}
                      {ep.lengthBytes ? ` · ${formatBytes(ep.lengthBytes)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="xs" onClick={() => void playEpisode(ep)}>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>{t.music.play}</span>
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => void downloadEpisode(ep)}>
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span className="hidden sm:inline">{t.podcasts.saveOpfs}</span>
                    </Button>
                  </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
