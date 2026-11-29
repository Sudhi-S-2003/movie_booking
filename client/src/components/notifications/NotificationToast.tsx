import React from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { X, Bell, ShieldAlert, CheckCircle2, ArrowRight, MessageCircle } from 'lucide-react';
import { NotificationType } from '../../constants/enums.js';
import { cn } from '../../utils/cn.js';

interface NotificationToastProps {
  toast: { id: string; title: string; message?: string; url?: string; type?: NotificationType | string };
  onRemove: (id: string) => void;
}

const look = (type: string | undefined) => {
  const t = String(type ?? '').toLowerCase();
  if (t === NotificationType.SECURITY_ALERT) return { icon: ShieldAlert, cls: 'bg-rose-500/12 text-rose-400', action: 'Review' };
  if (t === NotificationType.BOOKING_CONFIRMED) return { icon: CheckCircle2, cls: 'bg-emerald-500/12 text-emerald-400', action: 'View booking' };
  if (t.includes('chat') || t.includes('message')) return { icon: MessageCircle, cls: 'bg-primary/12 text-primary', action: 'Open chat' };
  return { icon: Bell, cls: 'bg-primary/12 text-primary', action: 'View' };
};

/** Rich in-app notification card (top-right), from realtime notifications. */
export const NotificationToast = React.memo(({ toast, onRemove }: NotificationToastProps) => {
  const navigate = useNavigate();
  const { icon: Icon, cls, action } = look(toast.type);

  const open = () => {
    if (!toast.url) return;
    onRemove(toast.id);
    if (/^https?:\/\//.test(toast.url)) window.location.assign(toast.url);
    else navigate(toast.url);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16, transition: { duration: 0.15 } }}
      role="status"
      className="pointer-events-auto flex w-full items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-2xl"
    >
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', cls)}><Icon className="h-[18px] w-[18px]" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-sm font-semibold text-ink">{toast.title}</p>
          <span className="shrink-0 text-xs text-muted">Just now</span>
        </div>
        {toast.message && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{toast.message}</p>}
        {toast.url && (
          <button type="button" onClick={open} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            {action} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>
      <button type="button" onClick={() => onRemove(toast.id)} aria-label="Dismiss notification" className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted hover:bg-ink/10 hover:text-ink">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </motion.div>
  );
});

NotificationToast.displayName = 'NotificationToast';
