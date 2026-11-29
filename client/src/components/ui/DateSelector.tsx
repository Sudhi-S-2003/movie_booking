import React from 'react';
import { cn } from '../../utils/cn.js';

interface DateSelectorProps {
  selectedDate: string;
  onDateChange: (iso: string) => void;
  daysCount?: number;
}

/** Same date key format the showtime API has always received. */
const toIso = (d: Date) => d.toISOString().split('T')[0] ?? '';

/** Horizontal day picker (today + next N days). */
export const DateSelector: React.FC<DateSelectorProps> = ({ selectedDate, onDateChange, daysCount = 7 }) => {
  const days = Array.from({ length: daysCount }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return {
      iso: toIso(d),
      weekday: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short' }),
      day: d.getDate(),
      month: d.toLocaleDateString(undefined, { month: 'short' }),
    };
  });
  return (
    <div role="radiogroup" aria-label="Choose a date" className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {days.map((d) => {
        const active = selectedDate === d.iso;
        return (
          <button
            key={d.iso}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onDateChange(d.iso)}
            className={cn('flex min-w-[4.5rem] shrink-0 flex-col items-center rounded-ui border px-3 py-2 transition-colors',
              active ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-ink hover:border-ink/25')}
          >
            <span className={cn('text-xs', active ? 'opacity-90' : 'text-muted')}>{d.weekday}</span>
            <span className="text-lg font-semibold leading-tight tabular-nums">{d.day}</span>
            <span className={cn('text-xs', active ? 'opacity-90' : 'text-muted')}>{d.month}</span>
          </button>
        );
      })}
    </div>
  );
};
