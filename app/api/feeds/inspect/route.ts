import dns from 'node:dns/promises';
import net from 'node:net';
import { NextRequest, NextResponse } from 'next/server';
import { parseFeedXml } from '@/lib/feedParser';
import { isYouTubeHost } from '@/modules/youtube/policies/youtubePolicyGuard';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function isDisallowedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    if (lower.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http(s) URLs are allowed.');
  }
  if (isYouTubeHost(parsed.hostname)) {
    throw new Error('YOUTUBE_OFFICIAL_PLAYER_ONLY');
  }
  if (
    parsed.hostname === 'localhost' ||
    parsed.hostname.endsWith('.local') ||
    parsed.hostname.endsWith('.internal')
  ) {
    throw new Error('Private hostnames are not permitted.');
  }

  if (net.isIP(parsed.hostname)) {
    if (isDisallowedIp(parsed.hostname)) {
      throw new Error('Private IP addresses are not permitted.');
    }
    return parsed;
  }

  const records = await dns.lookup(parsed.hostname, { all: true });
  if (!records.length || records.some((r) => isDisallowedIp(r.address))) {
    throw new Error('Resolved destination IP is not permitted.');
  }

  return parsed;
}

export async function GET(req: NextRequest) {
  const targetUrl = req.nextUrl.searchParams.get('url')?.trim() ?? '';
  if (!targetUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  try {
    let currentUrl = await assertSafeRemoteUrl(targetUrl);
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
          'User-Agent': 'tm-youtube-feed-inspector/1.0',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          return NextResponse.json({ error: 'Too many redirects' }, { status: 400 });
        }
        currentUrl = await assertSafeRemoteUrl(new URL(location, currentUrl).toString());
        continue;
      }

      response = res;
      break;
    }

    if (!response || !response.ok) {
      return NextResponse.json(
        { error: `Feed returned HTTP ${response?.status ?? 502}` },
        { status: 502 }
      );
    }

    const contentLength = Number(response.headers.get('content-length') ?? '0');
    if (contentLength > MAX_BYTES) {
      return NextResponse.json({ error: 'Feed exceeds 2 MB safety limit' }, { status: 413 });
    }

    const xml = (await response.text()).slice(0, MAX_BYTES);
    const parsedFeed = parseFeedXml(xml, currentUrl);

    return NextResponse.json(parsedFeed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to inspect feed URL';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
