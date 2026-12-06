import { useId, type ReactNode } from 'react';

export interface SliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  label: string;
  valueDisplay?: ReactNode;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function Slider({
  min,
  max,
  step = 1,
  value,
  onChange,
  label,
  valueDisplay,
  id,
  disabled = false,
  className = '',
}: SliderProps) {
  const generatedId = useId();
  const sliderId = id ?? generatedId;

  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-55' : ''} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={sliderId} className="text-xs sm:text-sm font-bold text-[var(--ink-primary)]">
          {label}
        </label>
        <span className="tabular-nums font-mono-num text-xs sm:text-sm font-bold text-[var(--gold-text)] bg-[var(--paper-gold-tint)] border border-[var(--border-gold)] rounded-md px-2 py-0.5">
          {valueDisplay ?? value}
        </span>
      </div>
      <input
        id={sliderId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="paper-slider"
      />
    </div>
  );
}
