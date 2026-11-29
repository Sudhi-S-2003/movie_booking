import { Link } from 'react-router-dom';
import { cn } from '../../../../utils/cn.js';

export interface ShowtimeChip { id: string; time: string }

/**
 * Best-effort "has this show started?" check. The grouped showtime data only
 * carries a locale-formatted time string, so it is parsed back (h:mm with an
 * optional am/pm marker) against the selected calendar day.
 */
export const isPastShowtime = (date: string | undefined, time: string): boolean => {
  if (!date) return false;
  const m = /(\d{1,2})[:.](\d{2})\s*([ap])?/i.exec(time);
  if (!m) return false;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const marker = m[3]?.toLowerCase();
  if (marker === 'p' && h < 12) h += 12;
  if (marker === 'a' && h === 12) h = 0;
  const now = new Date();
  // DateSelector keys "today" by the UTC date; map that key to the local calendar day.
  const todayKey = now.toISOString().split('T')[0];
  const [y, mo, d] = date === todayKey
    ? [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    : date.split('-').map(Number);
  if (!y || !mo || !d) return false;
  return new Date(y, mo - 1, d, h, min).getTime() < now.getTime();
};

/** Row of time chips; started shows render disabled instead of linking to booking. */
export const ShowtimeChips = ({ times, date }: { times: ShowtimeChip[]; date?: string | undefined }) => (
  <div className="flex flex-wrap gap-2">
    {times.map((st) => {
      const past = isPastShowtime(date, st.time);
      const base = 'min-w-[5.5rem] rounded-ui border px-3 py-2 text-center text-sm font-medium tabular-nums transition-colors';
      return past ? (
        <span key={st.id} aria-disabled="true" title="This show has started"
          className={cn(base, 'cursor-not-allowed border-line bg-surface-2 text-muted line-through opacity-60')}>
          {st.time}
        </span>
      ) : (
        <Link key={st.id} to={`/booking/${st.id}`}
          className={cn(base, 'border-primary/40 bg-surface text-primary hover:bg-primary hover:text-primary-fg')}>
          {st.time}
        </Link>
      );
    })}
  </div>
);
