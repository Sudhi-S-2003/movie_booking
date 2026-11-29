import { memo } from 'react';
import { ChevronLeft, MapPin, CalendarDays, Clock, MonitorPlay } from 'lucide-react';
import { IconButton } from '../../../../components/ui/index.js';

interface Named { title?: string; name?: string; city?: string; certification?: string }

interface BookingHeaderProps {
  movie: unknown;
  theatre: unknown;
  screen: unknown;
  showtime: { startTime: string; format?: string };
  onBack: () => void;
}

/** Populated fields may arrive as ids; render only what is present. */
const obj = (v: unknown): Named => (typeof v === 'object' && v ? (v as Named) : {});

/** Movie, cinema, screen and show time for the seat page. */
export const BookingHeader = memo(({ movie, theatre, screen, showtime, onBack }: BookingHeaderProps) => {
  const m = obj(movie), t = obj(theatre), s = obj(screen);
  const start = new Date(showtime.startTime);
  return (
    <div className="flex items-start gap-3 sm:gap-4">
      <IconButton label="Back" variant="secondary" onClick={onBack} className="mt-0.5"><ChevronLeft size={18} /></IconButton>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="truncate text-xl text-ink sm:text-2xl">{m.title ?? 'Select seats'}</h1>
          {m.certification && <span className="rounded border border-line px-1.5 py-0.5 text-xs text-muted">{m.certification}</span>}
          {showtime.format && <span className="rounded bg-primary/12 px-1.5 py-0.5 text-xs font-medium text-primary">{showtime.format}</span>}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {t.name && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" aria-hidden />{t.name}{t.city ? <span className="capitalize">, {t.city}</span> : null}</span>}
          <span className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" aria-hidden />{start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" aria-hidden />{start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
          {s.name && <span className="flex items-center gap-1.5"><MonitorPlay className="h-3.5 w-3.5" aria-hidden />{s.name}</span>}
        </div>
      </div>
    </div>
  );
});
BookingHeader.displayName = 'BookingHeader';
