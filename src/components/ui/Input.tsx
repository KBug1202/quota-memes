import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  error?: string;
  hint?: string;
  containerClassName?: string;
}

export function Input({
  label,
  prefix,
  suffix,
  error,
  hint,
  id,
  className = '',
  containerClassName = '',
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className={`space-y-1 ${containerClassName}`}>
      {label ? (
        <label htmlFor={inputId} className="block text-xs sm:text-sm font-bold text-[var(--ink-primary)]">
          {label}
        </label>
      ) : null}

      <div
        className={[
          'paper-input-frame flex items-center gap-2 rounded-xl px-3 py-1.5',
          error ? '!border-[var(--vermilion-fill)]' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {prefix ? (
          <span className="inline-flex items-center shrink-0 text-xs font-bold text-[var(--ink-secondary)]">
            {prefix}
          </span>
        ) : null}

        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          className={`w-full min-w-0 bg-transparent text-sm font-semibold text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none ${className}`}
          {...rest}
        />

        {suffix ? (
          <span className="inline-flex items-center shrink-0 text-xs font-bold text-[var(--ink-secondary)]">
            {suffix}
          </span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-xs font-bold text-[var(--vermilion-ink)]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[var(--ink-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}
