import { Link } from 'react-router-dom';
import { Star, ThumbsUp, BookmarkCheck } from 'lucide-react';
import { formatCountCompact } from '../../../../utils/format.js';

interface MovieCardProps {
  movie: any;
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : typeof v === 'string' && v ? [v] : []);

/** Poster card: rating (or interest for upcoming), certification, languages, genres. */
export const MovieCard = ({ movie }: MovieCardProps) => {
  const languages = asList(movie?.languages).length ? asList(movie?.languages) : asList(movie?.language);
  const upcoming = movie?.showStatus === 'upcoming';
  return (
    <Link to={`/movie/${movie?._id}`} className="group block min-w-0 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <div className="relative aspect-[2/3] overflow-hidden rounded-card border border-line bg-surface-2">
        {movie?.posterUrl && (
          <img src={movie.posterUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        )}
        <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-background/85 px-2 py-0.5 text-xs font-medium text-ink">
          {upcoming ? (
            <><ThumbsUp size={12} aria-hidden /> {formatCountCompact(movie?.interestedUsers?.length ?? 0)}</>
          ) : (
            <><Star size={12} className="fill-amber-400 text-amber-400" aria-hidden /> {movie?.rating ? Number(movie.rating).toFixed(1) : 'New'}</>
          )}
        </span>
        {movie?.isWatchlisted && (
          <span className="absolute right-2 top-2 rounded-full bg-background/85 p-1 text-primary" title="In your watchlist">
            <BookmarkCheck size={14} aria-label="In your watchlist" />
          </span>
        )}
      </div>
      <div className="mt-2 space-y-0.5 px-0.5">
        <h3 className="truncate text-sm font-semibold text-ink group-hover:text-primary">{movie?.title}</h3>
        <p className="truncate text-xs text-muted">
          {[movie?.certification, languages.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}
        </p>
        {asList(movie?.genres).length > 0 && (
          <p className="truncate text-xs text-muted">{asList(movie?.genres).slice(0, 2).join(', ')}</p>
        )}
      </div>
    </Link>
  );
};
