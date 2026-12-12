import type { MediaFormatDescriptor } from './domain/types';
import { BEST_MERGED_FORMAT_ID } from './extractors/ytDlpMap';

export type BatchDownloadMode = 'video' | 'audio';

export type DownloadFormatChoice =
  | 'best-video'
  | 'video-2160'
  | 'video-1440'
  | 'video-1080'
  | 'video-720'
  | 'video-480'
  | 'video-360'
  | 'best-audio'
  | 'audio-128';

interface FormatChoiceSpec {
  id: DownloadFormatChoice;
  mode: BatchDownloadMode;
  height?: number;
  bitrate?: number;
}

/** Choices offered in the downloads format select, most common first. */
export const DOWNLOAD_FORMAT_CHOICES: readonly FormatChoiceSpec[] = [
  { id: 'best-video', mode: 'video' },
  { id: 'best-audio', mode: 'audio' },
  { id: 'video-2160', mode: 'video', height: 2160 },
  { id: 'video-1440', mode: 'video', height: 1440 },
  { id: 'video-1080', mode: 'video', height: 1080 },
  { id: 'video-720', mode: 'video', height: 720 },
  { id: 'video-480', mode: 'video', height: 480 },
  { id: 'video-360', mode: 'video', height: 360 },
  { id: 'audio-128', mode: 'audio', bitrate: 128000 },
];

export function findFormatChoice(id: string): FormatChoiceSpec | undefined {
  return DOWNLOAD_FORMAT_CHOICES.find((choice) => choice.id === id);
}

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

/**
 * Resolves one format from the downloads select. "best-video" and "best-audio"
 * behave exactly like pickBestFormat. A height or bitrate choice caps the pick
 * and falls back to the best available stream when the source has no stream
 * under the cap, so a job is never dropped for a missing quality level.
 */
export function pickFormatForChoice(
  formats: MediaFormatDescriptor[],
  choice: DownloadFormatChoice
): MediaFormatDescriptor | undefined {
  const spec = findFormatChoice(choice);
  if (!spec) return pickBestFormat(formats, 'video');
  if (spec.mode === 'audio' && spec.bitrate === undefined) return pickBestFormat(formats, 'audio');
  if (spec.mode === 'video' && spec.height === undefined) return pickBestFormat(formats, 'video');

  if (spec.mode === 'audio') {
    const capped = formats
      .filter((f) => Boolean(f.audioCodec) && !f.videoCodec && bitrateOf(f) <= (spec.bitrate ?? 0))
      .sort((a, b) => bitrateOf(b) - bitrateOf(a))[0];
    return capped ?? pickBestFormat(formats, 'audio');
  }

  const capped = formats
    .filter(
      (f) =>
        Boolean(f.videoCodec) &&
        (Boolean(f.audioCodec) || f.isMuxed) &&
        (f.height ?? 0) <= (spec.height ?? 0)
    )
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || bitrateOf(b) - bitrateOf(a))[0];
  return capped ?? pickBestFormat(formats, 'video');
}
