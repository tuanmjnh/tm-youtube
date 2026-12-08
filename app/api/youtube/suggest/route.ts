import { NextRequest, NextResponse } from 'next/server';
import { youtubeSuggestParamsSchema, parseSearchParamsWithSchema } from '@/modules/youtube/domain/schemas';
import { suggestYouTubeVideos } from '@/modules/youtube/services/youtubeApi';
import type { YouTubeSuggestResponse } from '@/modules/youtube/domain/types';

export async function GET(req: NextRequest) {
  const parsed = parseSearchParamsWithSchema(req.nextUrl.searchParams, youtubeSuggestParamsSchema);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }

  const result = await suggestYouTubeVideos(parsed.data);
  const response: YouTubeSuggestResponse = {
    videos: result.items.slice(0, 5),
    source: result.source,
    notice: result.notice,
  };
  return NextResponse.json(response);
}
