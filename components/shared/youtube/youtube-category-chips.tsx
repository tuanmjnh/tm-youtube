'use client';

import { cn } from '@/lib/utils';
import type { YouTubeCategory } from '@/modules/youtube/domain/types';
import { useT } from '@/stores/preferences-store';

export function YouTubeCategoryChips({
  categories,
  selectedId,
  onSelect,
  allLabel,
}: {
  categories: YouTubeCategory[];
  selectedId: string | null;
  onSelect: (categoryId: string | null) => void;
  allLabel: string;
}) {
  const { t } = useT();
  if (categories.length === 0) return null;

  return (
    <div
      className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1"
      role="group"
      aria-label={t.a11y.youtubeCategories}
    >
      {[{ id: '', title: allLabel }, ...categories].map((category) => {
        const id = category.id || null;
        const active = selectedId === id;
        return (
          <button
            key={category.id || 'all'}
            type="button"
            onClick={() => onSelect(id)}
            aria-pressed={active}
            className={cn(
              'shrink-0 whitespace-nowrap rounded-[6px] border px-3 py-1.5 sm:px-2.5 sm:py-1 text-xs font-medium transition-colors min-h-[36px] sm:min-h-0 cursor-pointer',
              active
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:bg-accent/50 hover:text-foreground'
            )}
          >
            {category.title}
          </button>
        );
      })}
    </div>
  );
}
