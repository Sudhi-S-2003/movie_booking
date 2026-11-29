import { memo } from 'react';
import { cn } from '../../../../utils/cn.js';

interface SeatCountPickerProps {
  seatCount: number | null;
  max: number;
  onCountChange: (n: number | null) => void;
}

/** Party size: picks a whole block in one tap. "One by one" = free selection. */
export const SeatCountPicker = memo(({ seatCount, max, onCountChange }: SeatCountPickerProps) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
    <p className="text-sm font-medium text-ink">How many seats?</p>
    <div role="radiogroup" aria-label="Number of seats" className="no-scrollbar -mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1">
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={seatCount === n}
          onClick={() => onCountChange(n)}
          className={cn('h-9 min-w-9 shrink-0 rounded-ui border px-2 text-sm tabular-nums transition-colors',
            seatCount === n ? 'border-primary bg-primary font-medium text-primary-fg' : 'border-line text-ink hover:border-ink/30')}
        >
          {n}
        </button>
      ))}
      <button
        type="button"
        role="radio"
        aria-checked={seatCount === null}
        onClick={() => onCountChange(null)}
        className={cn('h-9 shrink-0 rounded-ui border px-3 text-sm transition-colors',
          seatCount === null ? 'border-primary bg-primary font-medium text-primary-fg' : 'border-line text-muted hover:text-ink')}
      >
        One by one
      </button>
    </div>
  </div>
));
SeatCountPicker.displayName = 'SeatCountPicker';
