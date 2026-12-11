import type { MediaFormatDescriptor } from './domain/types';
import { BEST_MERGED_FORMAT_ID } from './extractors/ytDlpMap';

export type BatchDownloadMode = 'video' | 'audio';

function bitrateOf(format: MediaFormatDescriptor): number {
  return format.bitrate ?? 0;
}

/**
 * Picks the best format for a batch entry. Video prefers yt-dlp's merged
 * "best video + audio" pseudo-format, then the tallest stream that carries audio.
 * Audio prefers an audio-only stream, then any stream with audio.
 */
export function pickBestFormat(
  formats: MediaFormatDescriptor[],
  mode: BatchDownloadMode
): MediaFormatDescriptor | undefined {
  if (formats.length === 0) return undefined;

  if (mode === 'audio') {
    const audioOnly = formats
      .filter((f) => Boolean(f.audioCodec) && !f.videoCodec)
      .sort((a, b) => bitrateOf(b) - bitrateOf(a))[0];
    if (audioOnly) return audioOnly;
    return (
      formats
        .filter((f) => Boolean(f.audioCodec))
        .sort((a, b) => (a.height ?? 0) - (b.height ?? 0) || bitrateOf(b) - bitrateOf(a))[0]
    );
  }

  const merged = formats.find((f) => f.id === BEST_MERGED_FORMAT_ID);
  if (merged) return merged;

  return (
    formats
      .filter((f) => Boolean(f.videoCodec) && (Boolean(f.audioCodec) || f.isMuxed))
      .sort(
        (a, b) =>
          (b.height ?? 0) - (a.height ?? 0) || bitrateOf(b) - bitrateOf(a)
      )[0] ?? formats[0]
  );
}
