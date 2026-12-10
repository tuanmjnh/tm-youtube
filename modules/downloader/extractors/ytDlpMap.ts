import type { MediaFormatDescriptor, MediaSourceDescriptor } from '../domain/types';

export type YtDlpFormat = {
  format_id?: string;
  format_note?: string;
  ext?: string;
  url?: string;
  vcodec?: string;
  acodec?: string;
  width?: number;
  height?: number;
  fps?: number;
  tbr?: number;
  abr?: number;
  filesize?: number;
  filesize_approx?: number;
  protocol?: string;
};

export type YtDlpInfo = {
  title?: string;
  uploader?: string;
  channel?: string;
  thumbnail?: string;
  duration?: number;
  extractor_key?: string;
  formats?: YtDlpFormat[];
  entries?: YtDlpInfo[];
};

// Storyboards and HTML error pages are reported as "formats" but are not media.
const NON_MEDIA_PROTOCOLS = new Set(['mhtml', 'storyboard']);

/** Merged "best video + best audio" pseudo-format, resolved by yt-dlp + ffmpeg. */
export const BEST_MERGED_FORMAT_ID = 'bestvideo*+bestaudio/best';

function formatLabel(f: YtDlpFormat): string {
  const ext = (f.ext ?? 'bin').toUpperCase();
  const hasVideo = Boolean(f.vcodec && f.vcodec !== 'none');
  const hasAudio = Boolean(f.acodec && f.acodec !== 'none');
  if (!hasVideo) {
    const kbps = f.abr ? ` ${Math.round(f.abr)}k` : '';
    return `${ext} audio${kbps}`;
  }
  const quality = f.height ? `${f.height}p` : f.format_note || 'video';
  const fps = f.fps && f.fps >= 50 ? `${Math.round(f.fps)}fps ` : '';
  return hasAudio ? `${ext} ${fps}${quality}` : `${ext} ${fps}${quality} (no audio)`;
}

function toFormatDescriptor(f: YtDlpFormat): MediaFormatDescriptor | null {
  if (!f.format_id) return null;
  if (f.protocol && NON_MEDIA_PROTOCOLS.has(f.protocol)) return null;
  const hasVideo = Boolean(f.vcodec && f.vcodec !== 'none');
  const hasAudio = Boolean(f.acodec && f.acodec !== 'none');
  if (!hasVideo && !hasAudio) return null;

  return {
    id: f.format_id,
    label: formatLabel(f),
    container: f.ext,
    videoCodec: hasVideo ? f.vcodec : undefined,
    audioCodec: hasAudio ? f.acodec : undefined,
    width: f.width,
    height: f.height,
    bitrate: f.tbr ? Math.round(f.tbr * 1000) : undefined,
    fileSizeBytes: f.filesize ?? f.filesize_approx,
    isMuxed: hasVideo && hasAudio,
    directUrl: typeof f.url === 'string' && /^https?:\/\//i.test(f.url) ? f.url : undefined,
    protocol: f.protocol,
    requiresMux: hasVideo && !hasAudio,
    mimeType: hasVideo
      ? `video/${f.ext ?? 'mp4'}`
      : f.ext === 'm4a'
        ? 'audio/mp4'
        : `audio/${f.ext ?? 'mpeg'}`,
  };
}

/** Maps a yt-dlp info dict to the app's descriptor. Shared by the server and browser engines. */
export function buildYtDlpDescriptor(
  info: YtDlpInfo,
  rawUrl: string,
  engine: 'client' | 'server'
): MediaSourceDescriptor {
  if (!info || info.entries?.length) {
    throw new Error('Playlists and multi-entry URLs are not supported. Paste a single media URL.');
  }

  const formats = (info.formats ?? [])
    .map(toFormatDescriptor)
    .filter((f): f is MediaFormatDescriptor => f !== null)
    .sort(
      (a, b) =>
        (b.height ?? 0) - (a.height ?? 0) ||
        Number(Boolean(b.directUrl)) - Number(Boolean(a.directUrl)) ||
        (b.bitrate ?? 0) - (a.bitrate ?? 0)
    );

  // yt-dlp lists every codec variant; keep only the best of each (container, height, audio) bucket.
  const seen = new Set<string>();
  const deduped = formats.filter((f) => {
    const key = `${f.container}|${f.height ?? 0}|${Boolean(f.audioCodec)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (deduped.length === 0) {
    throw new Error('No downloadable formats were found for this URL.');
  }

  // Offer merged output first: highest quality with audio, without the user picking two streams.
  deduped.unshift({
    id: BEST_MERGED_FORMAT_ID,
    label: 'MP4 best quality (merged)',
    container: 'mp4',
    isMuxed: true,
    requiresMux: true,
    mimeType: 'video/mp4',
  });

  const hasVideo = deduped.some((f) => Boolean(f.videoCodec));
  const hasAudioOnly = deduped.some((f) => !f.videoCodec && f.audioCodec);

  return {
    id: `src_${Date.now()}`,
    providerId: 'yt-dlp',
    engine,
    canonicalUrl: rawUrl.trim(),
    title: info.title ?? rawUrl,
    creator: info.uploader ?? info.channel,
    thumbnailUrl: info.thumbnail,
    durationSeconds: info.duration,
    mediaType: hasVideo ? 'audio-video' : hasAudioOnly ? 'audio' : 'unknown',
    transport: 'progressive',
    formats: deduped,
    capabilities: {
      canPlay: false,
      canDownload: true,
      canResume: false,
      requiresMux: true,
      requiresProxy: false,
      requiresHelper: engine === 'server',
    },
    policy: { status: 'allowed', code: 'ALLOWED' },
  };
}

export const YTDLP_EXTRACT_OPTIONS = {
  quiet: true,
  no_warnings: true,
  skip_download: true,
  noplaylist: true,
};

export function ytDlpDownloadOptions(formatId: string) {
  return {
    format: formatId,
    merge_output_format: 'mp4',
    quiet: true,
    no_warnings: true,
    noplaylist: true,
  };
}
