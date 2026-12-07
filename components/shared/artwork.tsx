'use client';

import * as React from 'react';
import { Disc3, Film, ListMusic, Music, Radio } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ArtworkKind = 'audio' | 'video' | 'podcast' | 'playlist' | 'youtube';

interface ArtworkProps {
  src?: string | null;
  alt: string;
  kind?: ArtworkKind;
  aspectRatio?: 'square' | 'video';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'full';
  className?: string;
  children?: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ArtworkProps['size']>, string> = {
  xs: 'h-9 w-9',
  sm: 'h-11 w-11',
  md: 'h-14 w-14',
  lg: 'h-24 w-24',
  full: 'w-full',
};

export function Artwork({
  src,
  alt,
  kind = 'audio',
  aspectRatio = 'square',
  size = 'md',
  className,
  children,
}: ArtworkProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const failed = Boolean(src && failedSrc === src);

  const FallbackIcon =
    kind === 'podcast'
      ? Radio
      : kind === 'playlist'
        ? ListMusic
        : kind === 'video' || kind === 'youtube'
          ? Film
          : kind === 'audio'
            ? Disc3
            : Music;

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden rounded-[8px] border border-border bg-muted flex items-center justify-center select-none',
        aspectRatio === 'video' ? 'aspect-video' : 'aspect-square',
        SIZE_CLASSES[size],
        className
      )}
    >
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/12 via-muted to-secondary/70 text-muted-foreground">
          <FallbackIcon className="h-1/3 w-1/3 min-h-4 min-w-4 opacity-75" aria-hidden="true" />
        </div>
      )}
      {children}
    </div>
  );
}
