import { memo } from 'react';

interface MembersSkeletonProps {
  rows?: number;
}

/** Loading placeholder rows for the members list. */
export const MembersSkeleton = memo(({ rows = 8 }: MembersSkeletonProps) => (
  <ul className="divide-y divide-line" role="status" aria-label="Loading members">
    {Array.from({ length: Math.min(rows, 8) }).map((_, i) => (
      <li key={i} className="flex items-center gap-4 py-3">
        <div className="h-10 w-10 animate-pulse rounded-full bg-surface-2" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
          <div className="h-3 w-1/4 animate-pulse rounded bg-surface-2" />
        </div>
        <div className="hidden h-3 w-20 animate-pulse rounded bg-surface-2 md:block" />
      </li>
    ))}
  </ul>
));

MembersSkeleton.displayName = 'MembersSkeleton';
