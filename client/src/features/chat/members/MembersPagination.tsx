import { memo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { buildPageWindow } from './utils/pageWindow.js';

type Size = 'lg' | 'sm';

interface MembersPaginationProps {
  page: number;
  totalPages: number;
  /** Disable all controls (e.g. while a load is in flight). */
  disabled?: boolean;
  /** Called with the new page number when the user clicks a control. */
  onChange: (next: number) => void;
  /** Visual size — `lg` for the main list footer, `sm` for the in-modal variant. */
  size?: Size;
}

const STYLES = {
  lg: {
    btn: 'w-10 h-10 rounded-ui text-sm',
    gap: 'px-2 text-muted',
    iconSz: 16,
  },
  sm: {
    btn: 'w-7 h-7 rounded-ui text-xs',
    gap: 'px-1 text-xs text-muted',
    iconSz: 12,
  },
} as const;

/**
 * Shared pagination control with a collapsed "1 … 5 6 7 … 20" window.
 * Used by the main members list and the Add Members modal's search results.
 */
export const MembersPagination = memo(({ page, totalPages, disabled = false, onChange, size = 'lg' }: MembersPaginationProps) => {
  if (totalPages <= 1) return null;

  const { btn, gap, iconSz } = STYLES[size];
  const window = buildPageWindow(page, totalPages);

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => onChange(page - 1)}
        disabled={disabled || page <= 1}
        className={`${btn} bg-surface-2 border border-line flex items-center justify-center text-muted hover:text-ink hover:bg-surface transition-all disabled:opacity-30 disabled:cursor-not-allowed`}
        aria-label="Previous page"
      >
        <ChevronLeft size={iconSz} />
      </button>

      {window.map((slot, i) =>
        slot === '…' ? (
          <span key={`gap-${i}`} className={`${gap} font-bold`}>
            …
          </span>
        ) : (
          <button
            key={slot}
            onClick={() => onChange(slot)}
            disabled={disabled}
            className={`${btn} font-medium transition-all ${
              slot === page
                ? 'bg-primary text-button-fg border border-primary'
                : 'bg-surface-2 border border-line text-muted hover:text-ink hover:bg-surface'
            }`}
          >
            {slot}
          </button>
        ),
      )}

      <button
        onClick={() => onChange(page + 1)}
        disabled={disabled || page >= totalPages}
        className={`${btn} bg-surface-2 border border-line flex items-center justify-center text-muted hover:text-ink hover:bg-surface transition-all disabled:opacity-30 disabled:cursor-not-allowed`}
        aria-label="Next page"
      >
        <ChevronRight size={iconSz} />
      </button>
    </div>
  );
});

MembersPagination.displayName = 'MembersPagination';
