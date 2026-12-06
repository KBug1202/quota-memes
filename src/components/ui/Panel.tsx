import type { HTMLAttributes, ReactNode } from 'react';

export type PanelVariant = 'cream' | 'ivory' | 'gold-tint' | 'stage';

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  showThread?: boolean;
  showCornerFolds?: boolean;
  variant?: PanelVariant;
}

const VARIANT_CLASSES: Record<PanelVariant, string> = {
  cream: 'anime-paper-surface text-[var(--ink-primary)]',
  ivory: 'bg-[var(--paper-ivory)] text-[var(--ink-primary)]',
  'gold-tint': 'bg-[var(--paper-gold-tint)] text-[var(--ink-primary)]',
  stage: 'bg-[var(--bg-stage-surface)] text-[var(--text-on-stage)]',
};

function CornerFoldSvg({ position }: { position: 'tl' | 'tr' | 'bl' | 'br' }) {
  const positionClass =
    position === 'tl'
      ? 'top-1.5 left-1.5 rotate-0'
      : position === 'tr'
        ? 'top-1.5 right-1.5 rotate-90'
        : position === 'br'
          ? 'bottom-1.5 right-1.5 rotate-180'
          : 'bottom-1.5 left-1.5 -rotate-90';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 14 14"
      className={`corner-fold absolute z-[2] ${positionClass}`}
      fill="none"
    >
      <path
        d="M1 13V3C1 1.895 1.895 1 3 1H13"
        stroke="var(--border-gold)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path d="M1 1L5 5H1V1Z" fill="var(--gold-main)" stroke="#241C14" strokeWidth="1" />
    </svg>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  showThread = true,
  showCornerFolds = true,
  variant = 'cream',
  children,
  className = '',
  ...rest
}: PanelProps) {
  const hasHeader = Boolean(title || subtitle || actions);

  return (
    <section
      className={[
        'paper-panel-frame relative rounded-2xl p-4 sm:p-5',
        showThread ? 'paper-inner-thread' : '',
        VARIANT_CLASSES[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {showCornerFolds ? (
        <>
          <CornerFoldSvg position="tl" />
          <CornerFoldSvg position="tr" />
          <CornerFoldSvg position="bl" />
          <CornerFoldSvg position="br" />
        </>
      ) : null}

      <div className="relative z-[3]">
        {hasHeader ? (
          <header className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ink-hairline)] pb-2.5">
            <div className="min-w-0">
              {title ? (
                <div className="flex items-center gap-2">
                  <span className="diamond-ornament" aria-hidden="true" />
                  <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight leading-snug truncate">
                    {title}
                  </h2>
                </div>
              ) : null}
              {subtitle ? (
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)] font-medium">{subtitle}</p>
              ) : null}
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
          </header>
        ) : null}

        {children}
      </div>
    </section>
  );
}
