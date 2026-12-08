'use client';

import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface YouTubeNoticeBadgeItem {
  id: string;
  icon: LucideIcon;
  /** Accessible name for the icon-only trigger. */
  label: string;
  title: string;
  description: string;
}

/** Compact icon + popover replacement for the full-width YouTube notice blocks. */
export function YouTubeNoticeBadges({ items }: { items: YouTubeNoticeBadgeItem[] }) {
  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((item) => (
        <Popover key={item.id}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={item.label}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
            >
              <item.icon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72">
            <p className="text-xs font-medium text-foreground">{item.title}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {item.description}
            </p>
          </PopoverContent>
        </Popover>
      ))}
    </div>
  );
}
