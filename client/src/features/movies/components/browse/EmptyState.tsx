import { SearchX } from 'lucide-react';
import { Button, EmptyState as KitEmptyState } from '../../../../components/ui/index.js';

interface EmptyStateProps {
  message: string;
  onReset: () => void;
  resetLabel?: string;
}

/** Browse empty state with a reset action (wraps the kit EmptyState). */
export const EmptyState = ({ message, onReset, resetLabel = 'Reset filters' }: EmptyStateProps) => (
  <KitEmptyState
    className="rounded-card border border-dashed border-line bg-surface"
    icon={<SearchX className="h-5 w-5" aria-hidden />}
    title={message}
    description="Try a different search or clear the filters."
    action={<Button variant="secondary" size="sm" onClick={onReset}>{resetLabel}</Button>}
  />
);
