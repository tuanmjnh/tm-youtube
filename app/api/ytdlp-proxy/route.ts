import { NextRequest, NextResponse } from 'next/server';
import { assertSafeRemoteUrl } from '@/lib/assertSafeRemoteUrl';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * The CORS proxy contract yt-dlp-wasm expects (same as its official Cloudflare Worker):
 * `?url=<target>`, target headers as JSON in X-Ytdlp-Headers, and the origin's status in
 * X-Ytdlp-Status, reason in X-Ytdlp-Reason and headers as [name, value] pairs in
 * X-Ytdlp-Response-Headers. Redirects are not followed; yt-dlp follows them itself.
 *
 * Same-origin only, so it is not a public open proxy. Set NEXT_PUBLIC_YTDLP_PROXY_URL to
 * point the browser at a Cloudflare Worker instead (that one needs CORS + an access key).
 */

// Header values must be ASCII for every client to read them.
function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u0080-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}

async function handle(req: NextRequest) {
  // Keep other sites from driving traffic through this origin. Browsers always send this
  // header, so only non-browser clients (which cannot be a victim of CSRF) skip the check.
  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
    return new NextResponse('Cross-site requests are not allowed.', { status: 403 });
  }

  const targetUrl = req.nextUrl.searchParams.get('url');
  if (!targetUrl) {
    return new NextResponse('Missing "url"', { status: 400 });
  }

  let target: URL;
  try {
    // Same guard as the server-side routes: no requests into the host network.
    target = await assertSafeRemoteUrl(targetUrl);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid target URL.';
    return new NextResponse(message, { status: 403 });
  }

  const headers = new Headers();
  try {
    const forwarded = JSON.parse(req.headers.get('X-Ytdlp-Headers') ?? '{}') as Record<string, string>;
    for (const [name, value] of Object.entries(forwarded)) headers.set(name, value);
  } catch {
    return new NextResponse('Invalid X-Ytdlp-Headers', { status: 400 });
  }
  // The runtime negotiates the encoding itself and decodes the body.
  headers.delete('accept-encoding');

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      redirect: 'manual',
      // @ts-expect-error -- Node's fetch needs duplex for a streamed request body.
      duplex: 'half',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new NextResponse(`Fetching the target failed: ${message}`, { status: 502 });
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      'X-Ytdlp-Status': String(upstream.status),
      'X-Ytdlp-Reason': upstream.statusText,
      'X-Ytdlp-Response-Headers': asciiJson([...upstream.headers]),
    },
  });
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PUT = handle;
