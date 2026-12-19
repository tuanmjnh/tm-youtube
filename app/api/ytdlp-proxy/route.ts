import { NextRequest, NextResponse } from 'next/server';
import { assertSafeRemoteUrl } from '@/lib/assertSafeRemoteUrl';
import { proxyRequestDenial } from '@/lib/ytdlpProxyAuth';
import { redactErrorMessage } from '@/modules/downloader/domain/urlClassifier';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const BLOCKED_FORWARD_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'forwarded',
  'x-real-ip',
  'origin',
  'accept-encoding',
]);

function isAllowedForwardHeader(name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (!lower || BLOCKED_FORWARD_HEADERS.has(lower)) return false;
  if (lower.startsWith('x-forwarded-') || lower.startsWith('sec-')) return false;
  return true;
}

/**
 * The CORS proxy contract yt-dlp-wasm expects (same as its official Cloudflare Worker):
 * `?url=<target>`, target headers as JSON in X-Ytdlp-Headers, and the origin's status in
 * X-Ytdlp-Status, reason in X-Ytdlp-Reason and headers as [name, value] pairs in
 * X-Ytdlp-Response-Headers. Redirects are not followed; yt-dlp follows them itself.
 *
 * Same-origin only, so it is not a public open proxy. Set NEXT_PUBLIC_YTDLP_PROXY_URL to
 * point the browser at a Cloudflare Worker instead (that one needs CORS + an access key).
 *
 * yt-dlp's fetch layer sends the key as X-Ytdlp-Key (see yt_dlp/networking/_fetch.py), so
 * setting YTDLP_PROXY_KEY (server-only, not NEXT_PUBLIC_) locks this route down.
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
  // The browser worker is the only intended caller. Scripts on other sites can omit
  // Sec-Fetch-Site, so absence is treated as untrusted rather than as "not a browser".
  const denial = proxyRequestDenial({
    fetchSite: req.headers.get('sec-fetch-site'),
    providedKey:
      req.headers.get('x-ytdlp-key') ?? req.nextUrl.searchParams.get('key'),
    requiredKey: process.env.YTDLP_PROXY_KEY,
  });
  if (denial) {
    return new NextResponse(denial.message, { status: denial.status });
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
    const message = err instanceof Error ? redactErrorMessage(err.message) : 'Invalid target URL.';
    return new NextResponse(message, { status: 403 });
  }

  const headers = new Headers();
  try {
    const forwarded = JSON.parse(req.headers.get('X-Ytdlp-Headers') ?? '{}') as Record<string, string>;
    for (const [name, value] of Object.entries(forwarded)) {
      if (isAllowedForwardHeader(name) && typeof value === 'string') {
        headers.set(name, value);
      }
    }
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
    const message = err instanceof Error ? redactErrorMessage(err.message) : 'Network error';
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
