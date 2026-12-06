import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
  accent?: 'jade' | 'gold';
  testId?: string;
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
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const scrollActiveTabIntoRow = (btn: HTMLButtonElement | null) => {
    const container = tablistRef.current;
    if (!container || !btn) return;
    const btnLeft = btn.offsetLeft;
    const btnRight = btnLeft + btn.offsetWidth;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;
    if (btnLeft < viewLeft) {
      container.scrollLeft = btnLeft;
    } else if (btnRight > viewRight) {
      container.scrollLeft = btnRight - container.clientWidth;
    }
  };

  useEffect(() => {
    const activeIndex = tabsRef.current.findIndex((t) => t.id === activeId);
    if (activeIndex >= 0) {
      scrollActiveTabIntoRow(buttonRefs.current[activeIndex]);
    }
  }, [activeId]);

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
      const nextBtn = buttonRefs.current[nextIndex];
      nextBtn?.focus();
      scrollActiveTabIntoRow(nextBtn);
    }
  };

  const sizeClass = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm';

  return (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`paper-tablist-frame tabs-scroll-row flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl p-1 ${className}`}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;
        const inactiveStyle =
          tab.accent === 'jade'
            ? 'border-2 border-[var(--jade-fill)] bg-[var(--jade-paper)] text-[var(--jade-ink)] hover:brightness-95'
            : tab.accent === 'gold'
              ? 'border-2 border-[var(--border-gold)] bg-[var(--paper-gold-tint)] text-[var(--gold-text)] hover:brightness-95'
              : 'border-2 border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--paper-ivory)]';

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
            data-testid={tab.testId}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            style={isActive ? { boxShadow: 'var(--paper-shadow-xs)' } : undefined}
            className={[
              'inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg font-bold transition-colors select-none focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2',
              sizeClass,
              isActive ? 'btn-3band-gold border-2 border-[#241C14]' : inactiveStyle,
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
