import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'gold' | 'jade' | 'vermilion' | 'paper' | 'lacquer';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  keepInk?: boolean;
  sheen?: boolean;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  gold: 'btn-3band-gold',
  jade: 'btn-3band-jade',
  vermilion: 'btn-3band-vermilion',
  paper: 'btn-3band-paper',
  lacquer: 'btn-3band-lacquer',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-2.5 py-1 text-xs rounded-lg gap-1.5',
  md: 'px-3.5 py-2 text-sm rounded-xl gap-2',
  lg: 'px-5 py-2.5 text-base rounded-xl gap-2.5',
};

export function Button({
  variant = 'paper',
  size = 'md',
  keepInk,
  sheen = true,
  icon,
  children,
  className = '',
  type = 'button',
  disabled = false,
  ...rest
}: ButtonProps) {
  const shouldKeepInk = keepInk ?? variant === 'gold';

  return (
    <button
      type={type}
      disabled={disabled}
      data-keep-ink={shouldKeepInk ? 'true' : undefined}
      className={[
        'btn-3band inline-flex items-center justify-center font-bold select-none leading-tight',
        sheen ? 'btn-sheen' : '',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        disabled ? 'opacity-55 cursor-not-allowed' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {icon ? <span className="inline-flex items-center shrink-0">{icon}</span> : null}
      {children ? <span className="relative z-[2] inline-flex items-center gap-1.5">{children}</span> : null}
    </button>
  );
}
