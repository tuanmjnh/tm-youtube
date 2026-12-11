import { NextRequest, NextResponse } from 'next/server';
import { proxyRequestDenial } from '@/lib/ytdlpProxyAuth';
import { hasCookies, readCookiesFromEnv } from '@/lib/ytdlpCookies';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Hands the operator's YouTube cookies.txt to the in-browser engine, which needs it as
 * `cookiefile` to get past the bot check on a datacenter IP. The server-side extractor
 * reads the env directly, so only the WASM engine uses this route.
 *
 * Anything that can load the app can call this, so enable it only on a deployment that is
 * private (Vercel Deployment Protection, password, or a personal domain).
 */
export async function GET(req: NextRequest) {
  const denial = proxyRequestDenial({
    fetchSite: req.headers.get('sec-fetch-site'),
    providedKey: req.headers.get('x-ytdlp-key') ?? req.nextUrl.searchParams.get('key'),
    requiredKey: process.env.YTDLP_PROXY_KEY,
  });
  if (denial) {
    return new NextResponse(denial.message, { status: denial.status });
  }

  const cookies = readCookiesFromEnv();
  if (!hasCookies(cookies)) {
    return new NextResponse(null, { status: 204 });
  }

  return new NextResponse(JSON.stringify({ cookies }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
