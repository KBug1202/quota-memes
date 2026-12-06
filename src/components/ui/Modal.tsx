import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './Button';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
  closeLabel?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidthClass = 'max-w-2xl',
  closeLabel = 'Đóng hộp thoại',
}: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0908]/75"
      data-testid="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`paper-modal-frame anime-paper-surface paper-inner-thread relative w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-2xl text-[var(--ink-primary)] overflow-hidden`}
      >
        <div className="relative z-[3] flex items-start justify-between gap-3 border-b-2 border-[var(--ink-hairline)] px-5 py-3.5 bg-[var(--paper-ivory)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="diamond-ornament" aria-hidden="true" />
              <h2 id={titleId} className="font-display text-lg font-extrabold leading-tight">
                {title}
              </h2>
            </div>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)] font-medium">{subtitle}</p>
            ) : null}
          </div>

          <Button
            variant="paper"
            size="sm"
            onClick={onClose}
            aria-label={closeLabel}
            className="shrink-0 !px-2 !py-1.5"
            icon={<X size={16} strokeWidth={2.2} />}
          />
        </div>

        <div className="relative z-[3] flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <div className="relative z-[3] border-t-2 border-[var(--ink-hairline)] px-5 py-3 bg-[var(--paper-ivory)] flex items-center justify-end gap-2">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
