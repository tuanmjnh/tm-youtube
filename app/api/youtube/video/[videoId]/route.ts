import { NextRequest, NextResponse } from 'next/server';
import { youtubeVideoIdSchema } from '@/modules/youtube/domain/schemas';
import { YouTubeApiError, getYouTubeVideo, hasYouTubeApiKey } from '@/modules/youtube/services/youtubeApi';
import { findCuratedVideo } from '@/modules/youtube/services/youtubeCatalog';
import type { YouTubeVideoResponse } from '@/modules/youtube/domain/types';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ videoId: string }> }
) {
  const { videoId: rawVideoId } = await params;
  const parsedId = youtubeVideoIdSchema.safeParse(rawVideoId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid video ID' }, { status: 400 });
  }

  try {
    const item = await getYouTubeVideo(parsedId.data);
    if (item) {
      const response: YouTubeVideoResponse = { item, source: 'youtube-api' };
      return NextResponse.json(response);
    }
    const curated = findCuratedVideo(parsedId.data);
    const response: YouTubeVideoResponse = {
      item: curated ?? null,
      source: 'curated-official',
      errorCode: !hasYouTubeApiKey()
        ? 'YOUTUBE_API_KEY_MISSING'
        : curated
          ? undefined
          : 'YOUTUBE_VIDEO_UNAVAILABLE',
      notice: !hasYouTubeApiKey()
        ? 'Showing curated metadata because live YouTube metadata is not configured.'
        : 'Video metadata is unavailable. The official embedded player may still work.',
    };
    return NextResponse.json(response);
  } catch (error) {
    const code = error instanceof YouTubeApiError ? error.code : 'YOUTUBE_API_UNAVAILABLE';
    const curated = findCuratedVideo(parsedId.data);
    const response: YouTubeVideoResponse = {
      item: curated ?? null,
      source: 'curated-official',
      errorCode: code,
      notice: error instanceof Error ? error.message : 'Unable to load video metadata.',
    };
    return NextResponse.json(response);
  }
}
