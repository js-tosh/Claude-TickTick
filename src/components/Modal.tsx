import { useEffect, useRef, type ReactNode } from 'react';
import { useBackHandler } from '../lib/backStack';
import { ArrowLeftIcon, CloseIcon } from './Icons';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** For a screen inside a dialog: Back (the arrow, Escape and Android back) goes up a level instead of closing. */
  onBack?: () => void;
  wide?: boolean;
  className?: string;
}

/** Accessible modal built on the native <dialog> element. */
export function Modal({ title, onClose, children, footer, onBack, wide, className }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const leave = onBack ?? onClose;
  useBackHandler(true, leave);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open) el.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      leave();
    };
    el.addEventListener('cancel', onCancel);
    return () => el.removeEventListener('cancel', onCancel);
  }, [leave]);

  return (
    <dialog
      ref={ref}
      className={`modal${wide ? ' modal-wide' : ''}${className ? ` ${className}` : ''}`}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          {onBack && (
            <button type="button" className="icon-btn modal-back" onClick={onBack} aria-label="Back">
              <ArrowLeftIcon />
            </button>
          )}
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        <div className="modal-content">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
    </dialog>
  );
}
