import { NextRequest, NextResponse } from 'next/server';
import {
  OFFICIAL_CURATED_YOUTUBE_VIDEOS,
  type YouTubeVideoItem,
} from '@/modules/youtube/services/youtubeCatalog';

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (!apiKey) {
    const filtered = q
      ? OFFICIAL_CURATED_YOUTUBE_VIDEOS.filter(
          (item) =>
            item.title.toLowerCase().includes(q.toLowerCase()) ||
            item.channelTitle.toLowerCase().includes(q.toLowerCase())
        )
      : OFFICIAL_CURATED_YOUTUBE_VIDEOS;

    return NextResponse.json({
      items: filtered,
      source: 'curated-official',
      notice:
        'YOUTUBE_API_KEY is not configured on the server. Showing curated official YouTube embeds; paste any YouTube link or video ID to open it in the official IFrame player.',
    });
  }

  try {
    const searchQuery = q || '4k nature music documentary';
    const endpoint = new URL('https://www.googleapis.com/youtube/v3/search');
    endpoint.searchParams.set('part', 'snippet');
    endpoint.searchParams.set('type', 'video');
    endpoint.searchParams.set('maxResults', '16');
    endpoint.searchParams.set('q', searchQuery);
    endpoint.searchParams.set('key', apiKey);

    const ytRes = await fetch(endpoint.toString(), {
      next: { revalidate: 300 },
    });

    if (!ytRes.ok) {
      return NextResponse.json(
        {
          items: OFFICIAL_CURATED_YOUTUBE_VIDEOS,
          source: 'curated-official',
          notice: `YouTube Data API returned HTTP ${ytRes.status}. Falling back to official curated embeds.`,
        },
        { status: 200 }
      );
    }

    const payload = (await ytRes.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          channelId?: string;
          publishedAt?: string;
          description?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
          };
        };
      }>;
    };

    const mapped: YouTubeVideoItem[] = (payload.items ?? [])
      .filter((entry) => entry.id?.videoId)
      .map((entry) => {
        const videoId = entry.id!.videoId!;
        return {
          videoId,
          title: entry.snippet?.title ?? 'YouTube Video',
          channelTitle: entry.snippet?.channelTitle ?? 'YouTube Channel',
          channelId: entry.snippet?.channelId ?? '',
          thumbnailUrl:
            entry.snippet?.thumbnails?.high?.url ||
            entry.snippet?.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          publishedAt: entry.snippet?.publishedAt
            ? new Date(entry.snippet.publishedAt).toLocaleDateString()
            : 'Official YouTube',
          description: entry.snippet?.description,
        };
      });

    return NextResponse.json({
      items: mapped,
      source: 'youtube-api',
    });
  } catch {
    return NextResponse.json({
      items: OFFICIAL_CURATED_YOUTUBE_VIDEOS,
      source: 'curated-official',
      notice: 'Unable to reach YouTube Data API right now. Showing official curated embeds.',
    });
  }
}
