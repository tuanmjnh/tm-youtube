import { NextRequest, NextResponse } from 'next/server';
import { assertSafeRemoteUrl } from '@/lib/assertSafeRemoteUrl';
import { isAllowedMediaStreamHost, mediaStreamRequestDenial } from '@/lib/mediaStreamGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_REDIRECT_HOPS = 3;
const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
] as const;

async function handleStream(req: NextRequest) {
  const denial = mediaStreamRequestDenial({
    fetchSite: req.headers.get('sec-fetch-site'),
    requestHost: req.headers.get('x-forwarded-host') ?? req.headers.get('host'),
    referer: req.headers.get('referer'),
    origin: req.headers.get('origin'),
    providedKey: req.headers.get('x-ytdlp-key') ?? req.nextUrl.searchParams.get('key'),
    requiredKey: process.env.YTDLP_PROXY_KEY,
  });
  if (denial) {
    return new NextResponse(denial.message, { status: denial.status });
  }

  const targetUrl = req.nextUrl.searchParams.get('url');
  if (!targetUrl) {
    return new NextResponse('Missing "url"', { status: 400 });
  }

  const upstreamHeaders = new Headers();
  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    upstreamHeaders.set('range', rangeHeader);
  }
  const ifRangeHeader = req.headers.get('if-range');
  if (ifRangeHeader) {
    upstreamHeaders.set('if-range', ifRangeHeader);
  }
  // Keep raw byte offsets intact for Range seeking on HTMLAudioElement.
  upstreamHeaders.set('accept-encoding', 'identity');
  upstreamHeaders.set('accept', '*/*');
  upstreamHeaders.set('referer', 'https://www.youtube.com/');
  upstreamHeaders.set('origin', 'https://www.youtube.com');

  let currentUrl = targetUrl;
  let upstream: Response | null = null;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const safeTarget = await assertSafeRemoteUrl(currentUrl);
      if (!isAllowedMediaStreamHost(safeTarget.hostname)) {
        return new NextResponse('Media stream host is not permitted.', { status: 403 });
      }

      const response = await fetch(safeTarget, {
        method: req.method,
        headers: upstreamHeaders,
        redirect: 'manual',
        signal: req.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);
        if (!location || hop === MAX_REDIRECT_HOPS) {
          return new NextResponse('Upstream redirect limit exceeded.', { status: 502 });
        }
        currentUrl = new URL(location, safeTarget).href;
        continue;
      }

      upstream = response;
      break;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return new NextResponse(null, { status: 499 });
    }
    const message = err instanceof Error ? err.message : 'Invalid media stream URL.';
    const isBlocked =
      message.includes('not permitted') || message.includes('Only http(s) URLs are allowed');
    return new NextResponse(message, { status: isBlocked ? 403 : 502 });
  }

  if (!upstream) {
    return new NextResponse('Failed to reach upstream media stream.', { status: 502 });
  }

  const responseHeaders = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const val = upstream.headers.get(name);
    if (val) {
      responseHeaders.set(name, val);
    }
  }
  if (!responseHeaders.has('content-type') && upstream.ok) {
    responseHeaders.set('content-type', 'audio/mp4');
  }
  if (!responseHeaders.has('accept-ranges') && upstream.ok) {
    responseHeaders.set('accept-ranges', 'bytes');
  }
  responseHeaders.set('cache-control', 'no-store');

  return new NextResponse(req.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = handleStream;
export const HEAD = handleStream;
