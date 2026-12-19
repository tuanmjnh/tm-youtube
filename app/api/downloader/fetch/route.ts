import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import { evaluateSourcePolicy } from '@/modules/downloader/policies/policyRegistry';
import { assertSafeRemoteUrl } from '@/lib/assertSafeRemoteUrl';
import { redactErrorMessage } from '@/modules/downloader/domain/urlClassifier';
import { downloadWithYtDlp } from '@/modules/downloader/extractors/ytDlpExtractor';
import { isServerExtractorSupported } from '@/modules/downloader/workers/vendorRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  wav: 'audio/wav',
};

/** Merges chosen streams with ffmpeg on the server, then streams the finished file. */
export async function GET(req: NextRequest) {
  const target = req.nextUrl.searchParams.get('url');
  const formatId = req.nextUrl.searchParams.get('format');
  if (!target || !formatId) {
    return NextResponse.json({ error: 'Missing url or format.' }, { status: 400 });
  }

  const policy = evaluateSourcePolicy(target);
  if (!policy.allowed) {
    return NextResponse.json({ error: policy.message, code: policy.code }, { status: 400 });
  }

  // Fail before the ~7s Pyodide boot and the downstream wait, not after.
  if (!isServerExtractorSupported()) {
    return NextResponse.json(
      {
        error: 'Server-side extraction needs Node 25 or newer. Use a browser with JSPI (Chrome/Edge) or upgrade the server runtime.',
        code: 'EXTRACTOR_REQUIRES_NODE_25',
      },
      { status: 501 }
    );
  }

  let filePath: string;
  try {
    await assertSafeRemoteUrl(target.trim());
    const result = await downloadWithYtDlp(target.trim(), formatId);
    filePath = result.filePath;
  } catch (err) {
    const message = err instanceof Error ? redactErrorMessage(err.message) : 'Download failed.';
    return NextResponse.json({ error: message, code: 'TRANSFER_FAILED' }, { status: 502 });
  }
  const stat = await fs.stat(filePath);
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const handle = await fs.open(filePath, 'r');

  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    await handle.close().catch(() => undefined);
    await fs.rm(path.dirname(filePath), { recursive: true, force: true }).catch(() => undefined);
  };
  // 'close' also fires when the client aborts mid-stream.
  const stream = handle.createReadStream();
  stream.on('close', () => void cleanup());
  stream.on('error', () => void cleanup());
  // Abort only destroys the stream; 'close' then cleans up once the fd is released.
  req.signal.addEventListener('abort', () => stream.destroy(), { once: true });

  const body = Readable.toWeb(stream) as ReadableStream<Uint8Array>;

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
      'content-length': String(stat.size),
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(filePath))}`,
      'cache-control': 'no-store',
    },
  });
}
