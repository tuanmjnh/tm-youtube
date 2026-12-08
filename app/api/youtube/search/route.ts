import { NextRequest, NextResponse } from 'next/server';
import { youtubeSearchParamsSchema, parseSearchParamsWithSchema } from '@/modules/youtube/domain/schemas';
import { searchYouTubeVideos } from '@/modules/youtube/services/youtubeApi';

export async function GET(req: NextRequest) {
  const parsed = parseSearchParamsWithSchema(req.nextUrl.searchParams, youtubeSearchParamsSchema);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }

  const result = await searchYouTubeVideos(parsed.data);
  return NextResponse.json(result);
}
