import { NextRequest, NextResponse } from 'next/server';
import { youtubeHomeParamsSchema, parseSearchParamsWithSchema } from '@/modules/youtube/domain/schemas';
import { getYouTubeHome } from '@/modules/youtube/services/youtubeApi';

export async function GET(req: NextRequest) {
  const parsed = parseSearchParamsWithSchema(req.nextUrl.searchParams, youtubeHomeParamsSchema);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }

  const result = await getYouTubeHome(parsed.data);
  return NextResponse.json(result);
}
