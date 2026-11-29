import { memo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, Loader2, Trash2, X, XCircle } from 'lucide-react';
import { useToastStore } from '../../store/toastStore.js';
import { useConfirmStore } from '../../utils/confirm.js';
import { cn } from '../../utils/cn.js';
import { Modal } from './overlay.js';
import { Button } from './actions.js';

const TOAST_STYLE = {
  success: { icon: CheckCircle2, cls: 'text-emerald-400' },
  error: { icon: XCircle, cls: 'text-rose-400' },
  info: { icon: Info, cls: 'text-primary' },
  loading: { icon: Loader2, cls: 'text-primary animate-spin' },
} as const;

/**
 * Toast stack (bottom-right on desktop, bottom-centre on phones). Driven by
 * `toast.success/error/info/loading/promise` from utils/toast.ts.
 */
export const Toaster = memo(() => {
  const toasts = useToastStore((s) => s.toasts);
  const remove = useToastStore((s) => s.removeToast);
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[9999] flex flex-col items-center gap-2 p-4 sm:inset-x-auto sm:right-0 sm:items-end sm:p-6"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}
      aria-live="polite"
      aria-relevant="additions"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const { icon: Icon, cls } = TOAST_STYLE[t.type];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
              role={t.type === 'error' ? 'alert' : 'status'}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-ui border border-line bg-surface px-4 py-3 shadow-2xl"
            >
              <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', cls)} aria-hidden />
              <p className="min-w-0 flex-1 text-sm text-ink">{t.message}</p>
              {t.type !== 'loading' && (
                <button type="button" onClick={() => remove(t.id)} aria-label="Dismiss" className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-ink/10 hover:text-ink">
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
});
Toaster.displayName = 'Toaster';

const CONFIRM_TONE = {
  danger: { icon: Trash2, cls: 'bg-rose-500/12 text-rose-400', button: 'danger' as const },
  warning: { icon: AlertTriangle, cls: 'bg-amber-500/12 text-amber-400', button: 'primary' as const },
  info: { icon: Info, cls: 'bg-primary/12 text-primary', button: 'primary' as const },
};

/** Confirmation dialog body shared by <ConfirmHost/> and <ConfirmModal/>. */
export const ConfirmContent = ({ tone = 'danger', message }: { tone?: keyof typeof CONFIRM_TONE; message?: React.ReactNode }) => {
  const { icon: Icon, cls } = CONFIRM_TONE[tone];
  return (
    <div className="flex items-start gap-4">
      <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', cls)}><Icon className="h-5 w-5" aria-hidden /></span>
      {message && <div className="pt-1.5 text-sm text-muted">{message}</div>}
    </div>
  );
};

export const confirmButtonVariant = (tone: keyof typeof CONFIRM_TONE = 'danger') => CONFIRM_TONE[tone].button;

/** Renders dialogs requested with `confirmDialog()` (mount once). */
export const ConfirmHost = () => {
  const request = useConfirmStore((s) => s.request);
  const settle = useConfirmStore((s) => s.settle);
  const tone = request?.tone ?? 'danger';
  return (
    <Modal
      open={Boolean(request)}
      onClose={() => settle(false)}
      title={request?.title ?? ''}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => settle(false)}>{request?.cancelText ?? 'Cancel'}</Button>
          <Button variant={confirmButtonVariant(tone)} onClick={() => settle(true)}>{request?.confirmText ?? 'Confirm'}</Button>
        </>
      }
    >
      <ConfirmContent tone={tone} message={request?.message} />
    </Modal>
  );
};
