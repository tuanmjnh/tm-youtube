'use client';

import * as React from 'react';
import { Slider } from '@/components/ui/slider';
import { formatDuration } from '@/lib/formatters';
import { cn } from '@/lib/utils';

export interface PlayerSeekBarProps {
  positionSeconds: number;
  durationSeconds: number;
  disabled?: boolean;
  ariaLabel?: string;
  onCommit: (seconds: number) => void;
  className?: string;
}

export function PlayerSeekBar({
  positionSeconds,
  durationSeconds,
  disabled = false,
  ariaLabel = 'Seek playback position',
  onCommit,
  className,
}: PlayerSeekBarProps) {
  const [draggingValue, setDraggingValue] = React.useState<number | null>(null);

  const hasValidDuration = Number.isFinite(durationSeconds) && durationSeconds > 0;
  const safeMax = hasValidDuration ? durationSeconds : 100;
  const clampedPos = Number.isFinite(positionSeconds)
    ? Math.max(0, hasValidDuration ? Math.min(positionSeconds, safeMax) : positionSeconds)
    : 0;
  const displayPos = draggingValue ?? clampedPos;
  const isDisabled = disabled || !hasValidDuration;

  return (
    <div className={cn('flex w-full items-center gap-2.5 select-none', className)}>
      <span className="min-w-[38px] text-right font-mono text-[11px] tabular-nums text-muted-foreground">
        {formatDuration(displayPos)}
      </span>
      <Slider
        aria-label={ariaLabel}
        value={[hasValidDuration ? displayPos : 0]}
        min={0}
        max={safeMax}
        step={1}
        disabled={isDisabled}
        onValueChange={([val]) => {
          if (isDisabled || !Number.isFinite(val)) return;
          setDraggingValue(val);
        }}
        onValueCommit={([val]) => {
          setDraggingValue(null);
          if (isDisabled || !Number.isFinite(val)) return;
          onCommit(val);
        }}
        className="flex-1 min-h-[36px] py-2"
      />
      <span className="min-w-[38px] font-mono text-[11px] tabular-nums text-muted-foreground">
        {hasValidDuration ? formatDuration(durationSeconds) : '--:--'}
      </span>
    </div>
  );
}
