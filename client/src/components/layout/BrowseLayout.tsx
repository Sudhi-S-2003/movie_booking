import type { ReactNode } from 'react';
import { Skeleton } from '../ui/index.js';
import { EmptyState } from '../../features/movies/components/browse/EmptyState.js';

interface BrowseLayoutProps {
  /** Header: rendered as "{title} {titleHighlight}" in sentence case. */
  title: string;
  titleHighlight: string;
  subtitle: string;

  /** Filter bar rendered between header and results */
  filterBar: ReactNode;

  /** Results state */
  loading: boolean;
  isEmpty: boolean;
  emptyMessage: string;
  onReset: () => void;

  /** Loading skeleton config */
  skeletonCount?: number;
  skeletonClassName?: string;
  /** Grid classes for the skeleton; should match the results grid. */
  gridClassName?: string;

  /** Result grid */
  children: ReactNode;

  /** Optional pagination component */
  pagination?: ReactNode;
}

export const BrowseLayout = ({
  title,
  titleHighlight,
  subtitle,
  filterBar,
  loading,
  isEmpty,
  emptyMessage,
  onReset,
  skeletonCount = 8,
  skeletonClassName = 'h-48 rounded-card',
  gridClassName = 'grid grid-cols-1 gap-4 md:grid-cols-2',
  children,
  pagination,
}: BrowseLayoutProps) => (
  <div className="space-y-6 pb-16">
    <header className="pt-2">
      <h1 className="text-2xl font-semibold text-ink sm:text-[1.75rem]">
        {title} {titleHighlight.toLowerCase()}
      </h1>
      <p className="mt-1 max-w-xl text-sm text-muted">{subtitle}</p>
    </header>

    <section>{filterBar}</section>

    <section className="space-y-6" aria-busy={loading}>
      {loading ? (
        <div className={gridClassName}>
          {Array.from({ length: skeletonCount }, (_, i) => <Skeleton key={i} className={skeletonClassName} />)}
        </div>
      ) : isEmpty ? (
        <EmptyState message={emptyMessage} onReset={onReset} />
      ) : (
        children
      )}
      {!loading && !isEmpty && pagination}
    </section>
  </div>
);
