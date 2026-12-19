'use client';

import * as React from 'react';
import { AlertCircle, Check, Film, Headphones, Loader2 } from 'lucide-react';
import { formatBytes, formatDuration } from '@/lib/formatters';
import { cn } from '@/lib/utils';
import type { MediaFormatDescriptor, MediaSourceDescriptor } from '@/modules/downloader/domain/types';

export interface SingleLinkFormatsProps {
  loading: boolean;
  error: string | null;
  descriptor: MediaSourceDescriptor | null;
  selectedFormatId: string;
  onSelectFormat: (formatId: string) => void;
  labels: {
    inspecting: string;
    title: string;
    hint: string;
    noResults: string;
    typeVideo: string;
    typeAudio: string;
    typeMuxed: string;
  };
}

function formatKindLabel(
  format: MediaFormatDescriptor,
  labels: Pick<SingleLinkFormatsProps['labels'], 'typeVideo' | 'typeAudio' | 'typeMuxed'>
): { text: string; isAudioOnly: boolean } {
  const mime = (format.mimeType ?? '').toLowerCase();
  const hasVideo = Boolean(format.videoCodec || format.height || mime.startsWith('video/'));
  const hasAudio = Boolean(format.audioCodec || mime.startsWith('audio/'));
  if (format.isMuxed && hasVideo) return { text: labels.typeMuxed, isAudioOnly: false };
  if (hasAudio && !hasVideo) return { text: labels.typeAudio, isAudioOnly: true };
  if (hasVideo && !hasAudio) return { text: labels.typeVideo, isAudioOnly: false };
  return { text: labels.typeMuxed, isAudioOnly: false };
}

export function SingleLinkFormats({
  loading,
  error,
  descriptor,
  selectedFormatId,
  onSelectFormat,
  labels,
}: SingleLinkFormatsProps) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-[8px] border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
        <span>{labels.inspecting}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-start gap-2 rounded-[8px] border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{error}</span>
      </div>
    );
  }

  if (!descriptor) return null;

  if (!descriptor.capabilities.canDownload || descriptor.formats.length === 0) {
    return (
      <div className="flex items-start gap-2 rounded-[8px] border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {descriptor.policy.reasonMessage || labels.noResults}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-[10px] border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">{descriptor.title}</p>
          <p className="text-[11px] text-muted-foreground">
            {labels.title} ({descriptor.formats.length})
            {descriptor.durationSeconds ? ` · ${formatDuration(descriptor.durationSeconds)}` : ''}
            {descriptor.creator ? ` · ${descriptor.creator}` : ''}
          </p>
        </div>
        <p className="text-[11px] text-muted-foreground">{labels.hint}</p>
      </div>

      <div
        role="radiogroup"
        aria-label={labels.title}
        className="grid max-h-60 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2"
      >
        {descriptor.formats.map((format) => {
          const isSelected = format.id === selectedFormatId;
          const kind = formatKindLabel(format, labels);
          const metaParts: string[] = [kind.text];
          if (format.container) metaParts.push(format.container.toUpperCase());
          if (format.height) metaParts.push(`${format.height}p`);
          else if (format.bitrate) metaParts.push(`${Math.round(format.bitrate / 1000)} kbps`);
          if (format.fileSizeBytes && format.fileSizeBytes > 0) {
            metaParts.push(formatBytes(format.fileSizeBytes));
          }

          return (
            <button
              key={format.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelectFormat(format.id)}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isSelected
                  ? 'border-primary bg-primary/8 text-foreground'
                  : 'border-border bg-card text-foreground hover:bg-accent/60'
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px]',
                    isSelected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  )}
                >
                  {kind.isAudioOnly ? (
                    <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Film className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{format.label}</p>
                  <p className="truncate font-mono text-[10px] text-muted-foreground">
                    {metaParts.join(' · ')}
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-background'
                )}
                aria-hidden="true"
              >
                {isSelected && <Check className="h-2.5 w-2.5" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
