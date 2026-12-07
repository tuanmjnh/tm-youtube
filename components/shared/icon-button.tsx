'use client';

import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'aria-label'> {
  icon: LucideIcon;
  label: string;
  tooltip?: string;
  iconClassName?: string;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ icon: Icon, label, tooltip, size = 'icon', variant = 'ghost', iconClassName, ...props }, ref) => {
    const btn = (
      <Button
        ref={ref}
        size={size}
        variant={variant}
        aria-label={label}
        {...props}
      >
        <Icon className={iconClassName ?? 'h-4 w-4'} aria-hidden="true" />
      </Button>
    );

    if (!tooltip) return btn;

    return (
      <Tooltip>
        <TooltipTrigger asChild>{btn}</TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    );
  }
);
IconButton.displayName = 'IconButton';
