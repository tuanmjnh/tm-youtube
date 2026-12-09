import { NextRequest, NextResponse } from 'next/server';
import { youtubeSearchParamsSchema, parseSearchParamsWithSchema } from '@/modules/youtube/domain/schemas';
import { searchYouTubeVideos } from '@/modules/youtube/services/youtubeApi';

export async function GET(req: NextRequest) {
  const parsed = parseSearchParamsWithSchema(req.nextUrl.searchParams, youtubeSearchParamsSchema);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }

  const result = await searchYouTubeVideos(parsed.data);
  return NextResponse.json(result, {
    headers:
      result.source === 'youtube-api'
        ? { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' }
        : { 'Cache-Control': 'no-store' },
  });
}
