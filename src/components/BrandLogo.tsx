import React from 'react';
import { cn } from '@/lib/utils';

interface BrandLogoProps {
  variant?: 'horizontal' | 'stacked' | 'mark';
  compact?: boolean;
  className?: string;
  markClassName?: string;
}

/**
 * Official Design Asia Group Brand Logo
 * Automatically tallies with Light & Dark theme foregrounds with zero opaque white box.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'horizontal',
  compact = false,
  className,
  markClassName,
}) => {
  if (variant === 'mark') {
    return (
      <img
        src="/icons/design-asia-emblem.png"
        alt="Design Asia Group"
        decoding="async"
        className={cn('h-8 w-auto object-contain select-none', markClassName, className)}
      />
    );
  }

  if (variant === 'stacked') {
    return (
      <div className={cn('inline-flex items-center justify-center select-none', className)}>
        <img
          src="/icons/design-asia-logo-light.png"
          alt="Design Asia Group"
          decoding="async"
          className={cn('h-24 sm:h-28 w-auto object-contain dark:hidden', markClassName)}
        />
        <img
          src="/icons/design-asia-logo-dark.png"
          alt="Design Asia Group"
          decoding="async"
          className={cn('hidden h-24 sm:h-28 w-auto object-contain dark:block', markClassName)}
        />
      </div>
    );
  }

  return (
    <div className={cn('inline-flex items-center gap-2.5 sm:gap-3 min-w-0 select-none', className)}>
      <img
        src="/icons/design-asia-emblem.png"
        alt="Design Asia"
        decoding="async"
        className={cn(
          'h-8 sm:h-9 w-auto object-contain shrink-0 rounded-[4px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.08)]',
          markClassName,
        )}
      />
      {!compact && (
        <div className="min-w-0 leading-tight">
          <span className="font-display font-bold text-[15px] sm:text-lg tracking-tight text-foreground block whitespace-nowrap">
            Design Asia
          </span>
          <span className="hidden sm:block text-[11px] font-medium text-muted-foreground truncate">
            TaskVision Workspace
          </span>
        </div>
      )}
    </div>
  );
};

export default BrandLogo;
