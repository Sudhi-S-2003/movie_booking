import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn.js';

/** Escape-to-close, body scroll lock and focus restore for an open overlay. */
const useOverlay = (open: boolean, onClose: () => void, panel: React.RefObject<HTMLElement | null>) => {
  // Keep the latest onClose without re-running the effect: callers pass a new
  // function every render, and re-running would steal focus back to the first
  // field on every keystroke.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    // Move focus into the panel so keyboard and screen-reader users land in it.
    requestAnimationFrame(() => {
      const target = panel.current?.querySelector<HTMLElement>('[autofocus], input, select, textarea, button:not([data-close])') ?? panel.current;
      target?.focus({ preventScroll: true });
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, [open, panel]); // run only when the overlay opens/closes
};

interface OverlayHeaderProps { title: ReactNode; description?: ReactNode; onClose: () => void; titleId: string }

const OverlayHeader = ({ title, description, onClose, titleId }: OverlayHeaderProps) => (
  <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
    <div className="min-w-0">
      <h2 id={titleId} className="text-lg font-semibold text-ink">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
    </div>
    <IconButton label="Close" onClick={onClose} data-close>
      <X size={18} />
    </IconButton>
  </header>
);

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Footer actions (right aligned). */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Prevent closing on backdrop click (e.g. while saving). */
  dismissible?: boolean;
}

/** Centred dialog with header, scrollable body and optional footer. */
export const Modal = ({ open, onClose, title, description, children, footer, size = 'md', dismissible = true }: ModalProps) => {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = () => { if (dismissible) onClose(); };
  useOverlay(open, close, panel);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-6">
          <motion.div className="absolute inset-0 bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} aria-hidden />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className={cn(
              'relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-2xl outline-none sm:rounded-card',
              { 'sm:max-w-sm': size === 'sm', 'sm:max-w-lg': size === 'md', 'sm:max-w-2xl': size === 'lg', 'sm:max-w-4xl': size === 'xl' },
            )}
          >
            <OverlayHeader title={title} description={description} onClose={close} titleId={titleId} />
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
            {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">{footer}</footer>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
};

export interface DrawerProps extends Omit<ModalProps, 'size' | 'dismissible'> {
  side?: 'right' | 'left';
  width?: 'sm' | 'md' | 'lg';
}

/** Side panel for pickers, filters and detail views. */
export const Drawer = ({ open, onClose, title, description, children, footer, side = 'right', width = 'md' }: DrawerProps) => {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open, onClose, panel);
  const offset = side === 'right' ? '100%' : '-100%';

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100]">
          <motion.div className="absolute inset-0 bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden />
          <motion.aside
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={{ x: offset }}
            animate={{ x: 0 }}
            exit={{ x: offset }}
            transition={{ type: 'tween', duration: 0.22 }}
            className={cn(
              'absolute inset-y-0 flex w-full flex-col border-line bg-surface shadow-2xl outline-none',
              side === 'right' ? 'right-0 border-l' : 'left-0 border-r',
              { 'sm:max-w-sm': width === 'sm', 'sm:max-w-md': width === 'md', 'sm:max-w-xl': width === 'lg' },
            )}
            style={{ paddingTop: 'env(safe-area-inset-top)' }}
          >
            <OverlayHeader title={title} description={description} onClose={onClose} titleId={titleId} />
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
            {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">{footer}</footer>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
};

/** Square icon-only button with a required accessible label. */
export const IconButton = ({ label, children, className, variant = 'ghost', size = 'md', ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: 'ghost' | 'secondary' | 'primary'; size?: 'sm' | 'md'; 'data-close'?: boolean }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    {...rest}
    className={cn('inline-flex shrink-0 items-center justify-center rounded-ui transition-colors disabled:cursor-not-allowed disabled:opacity-50', {
      'h-9 w-9': size === 'md',
      'h-8 w-8': size === 'sm',
      'text-muted hover:bg-ink/10 hover:text-ink': variant === 'ghost',
      'border border-line bg-surface-2 text-ink hover:bg-ink/10': variant === 'secondary',
      'bg-button text-button-fg hover:brightness-110': variant === 'primary',
    }, className)}
  >
    {children}
  </button>
);
