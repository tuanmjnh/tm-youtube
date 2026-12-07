import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    ok: true,
    app: 'tm-youtube',
    timestamp: new Date().toISOString(),
    capabilities: {
      youtubeDataApiConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    },
  });
}
