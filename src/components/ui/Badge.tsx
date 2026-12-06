import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant = 'gold' | 'jade' | 'vermilion' | 'sky' | 'paper';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  icon?: ReactNode;
  keepInk?: boolean;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  gold: 'bg-[var(--gold-bright)] border-[#241C14]',
  jade: 'bg-[var(--jade-paper)] text-[var(--jade-ink)] border-[var(--jade-fill)]',
  vermilion: 'bg-[var(--vermilion-paper)] text-[var(--vermilion-ink)] border-[var(--vermilion-fill)]',
  sky: 'bg-[var(--sky-paper)] text-[var(--sky-ink)] border-[var(--sky-fill)]',
  paper: 'bg-[var(--paper-ivory)] text-[var(--ink-primary)]',
};

export function Badge({
  variant = 'paper',
  icon,
  keepInk,
  children,
  className = '',
  ...rest
}: BadgeProps) {
  const shouldKeepInk = keepInk ?? variant === 'gold';

  return (
    <span
      data-keep-ink={shouldKeepInk ? 'true' : undefined}
      className={[
        'paper-badge-frame inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold leading-tight whitespace-nowrap',
        VARIANT_CLASSES[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {icon ? <span className="inline-flex items-center shrink-0">{icon}</span> : null}
      {children}
    </span>
  );
}
