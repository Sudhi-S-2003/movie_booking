import React from 'react';
import { Link } from 'react-router-dom';
import { ShowtimeChips, type ShowtimeChip } from './ShowtimeChips.js';

interface Screen { name: string; format: string; times: ShowtimeChip[] }

interface MovieShowtimeCardProps {
  movie: { id: string; title: string; posterUrl?: string; certification?: string; genres?: string[]; screens: Record<string, Screen> };
  date?: string | undefined;
}

/** One movie on the theatre page: small poster + title, then format rows of time chips. */
export const MovieShowtimeCard: React.FC<MovieShowtimeCardProps> = ({ movie, date }) => (
  <article className="flex gap-4 rounded-card border border-line bg-surface p-4 sm:p-5">
    <Link to={`/movie/${movie.id}`} className="hidden w-20 shrink-0 sm:block">
      <div className="aspect-[2/3] overflow-hidden rounded-ui border border-line bg-surface-2">
        {movie.posterUrl && <img src={movie.posterUrl} alt="" className="h-full w-full object-cover" loading="lazy" />}
      </div>
    </Link>
    <div className="min-w-0 flex-1">
      <Link to={`/movie/${movie.id}`} className="text-base font-semibold text-ink hover:underline">{movie.title}</Link>
      <p className="mt-0.5 text-xs text-muted">{[movie.certification, ...(movie.genres ?? []).slice(0, 3)].filter(Boolean).join(' · ')}</p>
      <div className="mt-3 space-y-3">
        {Object.values(movie.screens ?? {}).map((screen, i) => (
          <div key={`${screen.name}-${i}`} className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-xs font-medium text-ink">{screen.format}</span>
              <span className="text-xs text-muted">{screen.name}</span>
            </div>
            <ShowtimeChips times={screen.times} date={date} />
          </div>
        ))}
      </div>
    </div>
  </article>
);
