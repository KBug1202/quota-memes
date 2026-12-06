import { useId } from 'react';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  id,
  disabled = false,
  className = '',
}: ToggleSwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;

  return (
    <div
      className={`flex items-center justify-between gap-3 ${disabled ? 'opacity-55' : ''} ${className}`}
    >
      <div className="min-w-0">
        <label
          htmlFor={switchId}
          className={`block text-sm font-bold text-[var(--ink-primary)] ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {label}
        </label>
        {description ? (
          <p className="text-xs text-[var(--ink-secondary)] leading-snug">{description}</p>
        ) : null}
      </div>

      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={[
          'relative inline-flex h-7 w-13 shrink-0 items-center rounded-full border-2 border-[#241C14] p-0.5 transition-colors',
          checked ? 'bg-[var(--jade-fill)]' : 'bg-[var(--paper-parchment)]',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        ].join(' ')}
        style={{ boxShadow: 'var(--paper-shadow-xs)' }}
      >
        <span
          aria-hidden="true"
          className={[
            'inline-block h-5 w-5 rounded-full border-2 border-[#241C14] transition-transform',
            checked ? 'translate-x-6 bg-[#F7DA7E]' : 'translate-x-0 bg-[var(--paper-cream)]',
          ].join(' ')}
        />
      </button>
    </div>
  );
}
