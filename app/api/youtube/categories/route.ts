import { NextRequest, NextResponse } from 'next/server';
import { youtubeCategoriesParamsSchema, parseSearchParamsWithSchema } from '@/modules/youtube/domain/schemas';
import { getYouTubeCategories } from '@/modules/youtube/services/youtubeApi';

export async function GET(req: NextRequest) {
  const parsed = parseSearchParamsWithSchema(req.nextUrl.searchParams, youtubeCategoriesParamsSchema);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }

  const result = await getYouTubeCategories(parsed.data.regionCode);
  return NextResponse.json(result);
}
