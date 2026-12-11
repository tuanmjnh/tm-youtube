import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { MediaSourceDescriptor } from '../domain/types';
import { readCookiesFromEnv } from '@/lib/ytdlpCookies';
import {
  buildYtDlpDescriptor,
  YTDLP_EXTRACT_OPTIONS,
  ytDlpDownloadOptions,
  type YtDlpInfo,
} from './ytDlpMap';

export { BEST_MERGED_FORMAT_ID } from './ytDlpMap';

type YtDlpHandle = {
  extractInfo(url: string, options?: Record<string, unknown>): Promise<YtDlpInfo>;
  download(
    url: string | Record<string, unknown>,
    options?: Record<string, unknown>,
    download?: { onProgress?: (e: unknown) => void; outputDir?: string }
  ): Promise<Array<{ name: string; path: string; size: number; mimeType: string }>>;
  close(): Promise<void>;
};

let handlePromise: Promise<YtDlpHandle> | null = null;

/** One Pyodide instance per server process; init costs ~7s. */
export function getYtDlpHandle(): Promise<YtDlpHandle> {
  if (!handlePromise) {
    handlePromise = (async () => {
      const { createYtDlp } = await import('@project516/yt-dlp-wasm');
      return (await createYtDlp({ cookies: readCookiesFromEnv() })) as unknown as YtDlpHandle;
    })();
    handlePromise.catch(() => {
      handlePromise = null;
    });
  }
  return handlePromise;
}

export async function extractMediaWithYtDlp(rawUrl: string): Promise<MediaSourceDescriptor> {
  const ytdlp = await getYtDlpHandle();
  const info = await ytdlp.extractInfo(rawUrl, YTDLP_EXTRACT_OPTIONS);
  return buildYtDlpDescriptor(info, rawUrl, 'server');
}

export interface YtDlpDownloadResult {
  filePath: string;
  fileName: string;
  sizeBytes: number;
}

/**
 * Downloads (and merges, for video-only selections) into a temp dir on the server.
 * Note: node.mjs mis-stats Windows paths, so the produced file is found by listing the dir.
 */
export async function downloadWithYtDlp(
  rawUrl: string,
  formatId: string
): Promise<YtDlpDownloadResult> {
  const ytdlp = await getYtDlpHandle();
  const outputDir = path.join(os.tmpdir(), `tm-ytdlp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(outputDir, { recursive: true });

  try {
    await ytdlp.download(
      rawUrl,
      { ...ytDlpDownloadOptions(formatId), outtmpl: '%(title).200B.%(ext)s' },
      { outputDir }
    );
  } catch (err) {
    // shortcut: node.mjs stats Windows paths as D:\home\pyodide\C:\..., so a finished
    // file can still throw here. Only surface the error when nothing was written.
    const written = await fs.readdir(outputDir).catch(() => [] as string[]);
    if (!written.some((name) => !name.endsWith('.part') && !name.endsWith('.ytdl'))) throw err;
  }

  const entries = await fs.readdir(outputDir);
  const produced = entries.find((name) => !name.endsWith('.part') && !name.endsWith('.ytdl'));
  if (!produced) {
    await fs.rm(outputDir, { recursive: true, force: true });
    throw new Error('yt-dlp finished without producing a file.');
  }

  const filePath = path.join(outputDir, produced);
  const stat = await fs.stat(filePath);
  if (stat.size === 0) {
    await fs.rm(outputDir, { recursive: true, force: true });
    throw new Error('yt-dlp produced an empty file.');
  }

  return { filePath, fileName: produced, sizeBytes: stat.size };
}
