import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn.js';
import { Button } from './actions.js';

export interface Crumb { label: string; to?: string }

/** Page title, optional description, breadcrumbs and primary actions. */
export const PageHeader = ({ title, description, actions, breadcrumbs, icon }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; breadcrumbs?: Crumb[]; icon?: ReactNode;
}) => (
  <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 text-sm text-muted">
          {breadcrumbs.map((c, i) => (
            <span key={`${c.label}-${i}`} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden />}
              {c.to ? <Link to={c.to} className="hover:text-ink">{c.label}</Link> : <span className="text-ink/80">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <h1 className="flex items-center gap-3 text-ink" style={{ fontSize: 'calc(1.75rem * var(--theme-heading-scale, 1))' }}>
        {icon && <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-ui bg-primary/12 text-primary">{icon}</span>}
        <span className="min-w-0 truncate">{title}</span>
      </h1>
      {description && <p className="mt-1.5 max-w-2xl text-sm text-muted sm:text-[0.9375rem]">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

/** Centred content column with a standard max width. */
export const PageContainer = ({ children, width = 'default', className }: { children: ReactNode; width?: 'narrow' | 'default' | 'wide' | 'full'; className?: string }) => (
  <div className={cn('mx-auto w-full', { 'max-w-3xl': width === 'narrow', 'max-w-6xl': width === 'default', 'max-w-7xl': width === 'wide' }, className)}>
    {children}
  </div>
);

/** Card-like section with optional title, description and actions. */
export const Panel = ({ title, description, actions, children, className, padded = true }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean;
}) => (
  <section className={cn('rounded-card border border-line bg-surface', padded && 'p-5 sm:p-6', className)}>
    {(title || actions) && (
      <header className={cn('mb-5 flex flex-wrap items-start justify-between gap-3', !padded && 'px-5 pt-5 sm:px-6 sm:pt-6')}>
        <div className="min-w-0">
          {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
    )}
    {children}
  </section>
);

export const StatCard = ({ label, value, hint, icon, tone = 'default' }: {
  label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad';
}) => (
  <div className="rounded-card border border-line bg-surface p-5">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-medium text-muted">{label}</p>
      {icon && <span className="text-muted">{icon}</span>}
    </div>
    <p className={cn('mt-2 text-2xl font-semibold tabular-nums tracking-tight', {
      'text-ink': tone === 'default', 'text-emerald-400': tone === 'good', 'text-amber-400': tone === 'warn', 'text-rose-400': tone === 'bad',
    })}>{value}</p>
    {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
  </div>
);

/** Responsive grid for stat cards / tiles. */
export const Grid = ({ children, cols = 4, className }: { children: ReactNode; cols?: 2 | 3 | 4; className?: string }) => (
  <div className={cn('grid gap-4 sm:grid-cols-2', { 'lg:grid-cols-3': cols === 3, 'lg:grid-cols-4': cols === 4 }, className)}>{children}</div>
);

/** Horizontally scrollable table with consistent typography. */
export const DataTable = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('-mx-5 overflow-x-auto sm:-mx-6', className)}>
    <table className="w-full min-w-[640px] text-left text-sm [&_td]:px-5 [&_td]:py-3 [&_td]:align-middle [&_th]:px-5 [&_th]:py-2.5 [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted sm:[&_td]:px-6 sm:[&_th]:px-6 [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_tbody_tr:hover]:bg-ink/[0.03]">
      {children}
    </table>
  </div>
);

export const Pager = ({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) =>
  totalPages <= 1 ? null : (
    <div className="mt-4 flex items-center justify-end gap-2 text-sm text-muted">
      <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
      <span className="tabular-nums">Page {page} of {totalPages}</span>
      <Button variant="ghost" size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next</Button>
    </div>
  );
