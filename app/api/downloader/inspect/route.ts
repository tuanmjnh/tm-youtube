import { NextRequest, NextResponse } from 'next/server';
import { evaluateSourcePolicy } from '@/modules/downloader/policies/policyRegistry';
import { assertSafeRemoteUrl } from '@/lib/assertSafeRemoteUrl';
import { redactErrorMessage } from '@/modules/downloader/domain/urlClassifier';
import { extractMediaWithYtDlp } from '@/modules/downloader/extractors/ytDlpExtractor';
import { isServerExtractorSupported } from '@/modules/downloader/workers/vendorRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  let body: { url?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body with a "url" string.' }, { status: 400 });
  }
  if (typeof body.url !== 'string' || !body.url.trim()) {
    return NextResponse.json({ error: 'Missing "url".' }, { status: 400 });
  }

  const policy = evaluateSourcePolicy(body.url);
  if (!policy.allowed) {
    return NextResponse.json({ error: policy.message, code: policy.code }, { status: 400 });
  }

  try {
    // The extractor makes outbound requests; reject anything aimed at the host network.
    await assertSafeRemoteUrl(body.url.trim());
    if (!isServerExtractorSupported()) {
      return NextResponse.json(
        {
          error: 'Server-side extraction needs Node 25 or newer. Use a browser with JSPI (Chrome/Edge) or upgrade the server runtime.',
          code: 'EXTRACTOR_REQUIRES_NODE_25',
        },
        { status: 501 }
      );
    }
    const descriptor = await extractMediaWithYtDlp(body.url.trim());
    return NextResponse.json(descriptor);
  } catch (err) {
    const message = err instanceof Error ? redactErrorMessage(err.message) : 'Extraction failed.';
    return NextResponse.json({ error: message, code: 'EXTRACTOR_UNAVAILABLE' }, { status: 502 });
  }
}
