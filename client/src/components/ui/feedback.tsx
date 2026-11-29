import type { ReactNode } from 'react';
import { Loader2, AlertTriangle, Inbox } from 'lucide-react';
import { cn } from '../../utils/cn.js';
import { errorMessage } from '../../features/platform/format.js';
import { Button } from './actions.js';

// ── Status badges ─────────────────────────────────────────────────────────

const GOOD = 'bg-emerald-500/12 text-emerald-400 ring-emerald-500/25';
const WARN = 'bg-amber-500/12 text-amber-400 ring-amber-500/25';
const INFO = 'bg-primary/12 text-primary ring-primary/25';
const BAD = 'bg-rose-500/12 text-rose-400 ring-rose-500/25';

const BADGE_TONES: Record<string, string> = {
  active: GOOD, settled: GOOD, paid: GOOD, approved: GOOD, enabled: GOOD, published: GOOD, success: GOOD, resolved: GOOD,
  suspended: WARN, frozen: WARN, pending: WARN, draft: WARN, warning: WARN, in_progress: WARN,
  unbilled: INFO, invoiced: INFO, issued: INFO, beta: INFO, info: INFO, open: INFO,
  closed: BAD, disabled: BAD, rejected: BAD, danger: BAD, error: BAD,
};

const sentence = (s: string) => {
  const t = s.replace(/_/g, ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Status pill. `value` picks the colour (e.g. active, pending, closed). */
export const Badge = ({ value, label, icon }: { value: string; label?: ReactNode; icon?: ReactNode }) => (
  <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
    BADGE_TONES[value.toLowerCase()] ?? 'bg-ink/5 text-muted ring-line')}>
    {icon}{label ?? sentence(value)}
  </span>
);

// ── Loading / empty / error ───────────────────────────────────────────────

export const Spinner = ({ label = 'Loading…', className }: { label?: string; className?: string }) => (
  <div className={cn('flex items-center justify-center gap-3 py-12 text-sm text-muted', className)} role="status">
    <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {label}
  </div>
);

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cn('animate-pulse rounded-ui bg-ink/[0.06]', className)} aria-hidden />
);

/** Friendly empty state with an optional action. */
export const EmptyState = ({ icon, title, description, action, className }: {
  icon?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string;
}) => (
  <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
    <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-ink/[0.06] text-muted">
      {icon ?? <Inbox className="h-5 w-5" aria-hidden />}
    </span>
    <p className="text-[0.9375rem] font-medium text-ink">{title}</p>
    {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
    {action && <div className="mt-5">{action}</div>}
  </div>
);

/** Uniform loading / error / empty handling for query-driven sections. */
export const QueryState = ({ isLoading, error, isEmpty, emptyText = 'Nothing here yet', emptyDescription, emptyAction, onRetry, children }: {
  isLoading: boolean; error: unknown; isEmpty?: boolean; emptyText?: string; emptyDescription?: ReactNode; emptyAction?: ReactNode;
  onRetry?: () => void; children: ReactNode;
}) => {
  if (isLoading) return <Spinner />;
  if (error) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-5 w-5 text-rose-400" aria-hidden />}
        title="Something went wrong"
        description={errorMessage(error)}
        {...(onRetry ? { action: <Button variant="secondary" onClick={onRetry}>Try again</Button> } : {})}
      />
    );
  }
  if (isEmpty) return <EmptyState title={emptyText} description={emptyDescription} action={emptyAction} />;
  return <>{children}</>;
};

/** Inline notice (info / success / warning / error). */
export const Notice = ({ tone = 'info', title, children, action }: {
  tone?: 'info' | 'success' | 'warning' | 'error'; title?: ReactNode; children?: ReactNode; action?: ReactNode;
}) => (
  <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex flex-wrap items-start justify-between gap-3 rounded-ui border px-4 py-3 text-sm', {
    'border-primary/30 bg-primary/10 text-ink': tone === 'info',
    'border-emerald-500/30 bg-emerald-500/10 text-ink': tone === 'success',
    'border-amber-500/30 bg-amber-500/10 text-ink': tone === 'warning',
    'border-rose-500/30 bg-rose-500/10 text-ink': tone === 'error',
  })}>
    <div className="min-w-0">
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cn('text-ink/80', title && 'mt-0.5 text-[0.8125rem]')}>{children}</div>}
    </div>
    {action}
  </div>
);

/** Round avatar with image or initials. */
export const Avatar = ({ name, src, size = 'md' }: { name: string; src?: string | null; size?: 'sm' | 'md' | 'lg' }) => {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  const cls = cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 font-semibold text-primary', {
    'h-8 w-8 text-xs': size === 'sm', 'h-10 w-10 text-sm': size === 'md', 'h-14 w-14 text-base': size === 'lg',
  });
  return src ? <img src={src} alt="" className={cn(cls, 'object-cover')} /> : <span className={cls} aria-hidden>{initials}</span>;
};
