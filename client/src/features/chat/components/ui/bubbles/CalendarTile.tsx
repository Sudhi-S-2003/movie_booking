import { memo } from 'react';

/** Calendar-page tile: coloured month strip over a big day number. */
export const CalendarTile = memo(({ date, utc }: { date: Date; utc?: boolean }) => {
  const tz = utc ? { timeZone: 'UTC' as const } : {};
  const month = new Intl.DateTimeFormat(undefined, { month: 'short', ...tz }).format(date).toUpperCase();
  const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', ...tz }).format(date);
  return (
    <div className="flex h-12 w-12 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface text-center shadow-sm" aria-hidden>
      <span className="bg-primary py-0.5 text-[10px] font-bold leading-tight tracking-wide text-white">{month}</span>
      <span className="flex flex-1 items-center justify-center text-lg font-bold leading-none tabular-nums text-ink">{day}</span>
    </div>
  );
});

CalendarTile.displayName = 'CalendarTile';
