import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
}

export interface TabsProps<T extends string = string> {
  tabs: TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function Tabs<T extends string = string>({
  tabs,
  activeId,
  onChange,
  ariaLabel = 'Danh sách thẻ',
  size = 'md',
  className = '',
}: TabsProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (tabs.length === 0) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = tabs[nextIndex];
      onChange(targetTab.id);
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  const sizeClass = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`paper-tablist-frame inline-flex flex-wrap items-center gap-1.5 rounded-xl p-1 ${className}`}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            role="tab"
            type="button"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            data-keep-ink={isActive ? 'true' : undefined}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            style={isActive ? { boxShadow: 'var(--paper-shadow-xs)' } : undefined}
            className={[
              'inline-flex items-center gap-1.5 rounded-lg font-bold transition-colors select-none',
              sizeClass,
              isActive
                ? 'btn-3band-gold border-2 border-[#241C14]'
                : 'border-2 border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--paper-ivory)]',
            ].join(' ')}
          >
            {tab.icon ? <span className="inline-flex items-center shrink-0">{tab.icon}</span> : null}
            <span>{tab.label}</span>
            {tab.badge ? <span className="inline-flex items-center shrink-0">{tab.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
