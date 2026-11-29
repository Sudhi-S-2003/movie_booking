import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, ChevronRight } from 'lucide-react';
import { ShowtimeChips, type ShowtimeChip } from './ShowtimeChips.js';

interface Screen { name: string; format: string; times: ShowtimeChip[] }

interface TheatreShowtimeCardProps {
  theatre: { id: string; name: string; city?: string; address?: string; screens: Record<string, Screen> };
  currentMovieId?: string | undefined;
  date?: string | undefined;
}

/** One cinema on the movie page: name/location, then a format row of time chips per screen. */
export const TheatreShowtimeCard: React.FC<TheatreShowtimeCardProps> = ({ theatre, currentMovieId, date }) => {
  const screens = Object.values(theatre.screens ?? {});
  return (
    <article className="rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-ink">{theatre.name}</h3>
          {(theatre.city || theatre.address) && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
              <MapPin size={12} aria-hidden /> <span className="truncate">{[theatre.address, theatre.city].filter(Boolean).join(', ')}</span>
            </p>
          )}
        </div>
        <Link to={`/theatre/${theatre.id}${currentMovieId ? `?movieId=${currentMovieId}` : ''}`}
          className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-muted hover:text-ink">
          Cinema info <ChevronRight size={14} aria-hidden />
        </Link>
      </div>
      <div className="mt-4 space-y-3">
        {screens.map((screen, i) => (
          <div key={`${screen.name}-${i}`} className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
            <div className="flex shrink-0 items-center gap-2 sm:w-40 sm:pt-2">
              <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-xs font-medium text-ink">{screen.format}</span>
              <span className="truncate text-xs text-muted">{screen.name}</span>
            </div>
            <ShowtimeChips times={screen.times} date={date} />
          </div>
        ))}
      </div>
    </article>
  );
};
