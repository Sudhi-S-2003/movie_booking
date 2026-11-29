import { memo } from 'react';
import { Users } from 'lucide-react';

/** Empty state for a page with no members (e.g. after removing the last one). */
export const MembersEmpty = memo(() => (
  <div className="flex flex-col items-center gap-2 py-12 text-center text-muted">
    <Users className="h-6 w-6" aria-hidden />
    <p className="text-sm">No members on this page.</p>
  </div>
));

MembersEmpty.displayName = 'MembersEmpty';
