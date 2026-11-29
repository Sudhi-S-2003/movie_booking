import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Film, Star } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { moviesApi } from '../../../services/api/index.js';
import { useBookingStore } from '../../../store/bookingStore.js';
import { useDebounce } from '../../../hooks/useDebounce.js';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_META } from '../../../constants/seo.constants.js';
import { EmptyState, IconButton, QueryState, Skeleton, buttonClass } from '../../../components/ui/index.js';
import { MovieCard } from '../components/browse/MovieCard.js';

const HERO_COUNT = 5;
const HERO_INTERVAL = 7000;

export const Home = () => {
  const { searchQuery } = useBookingStore();
  const search = useDebounce(searchQuery ?? '', 400);

  const nowShowing = useQuery({
    queryKey: ['movies', 'trending', search],
    queryFn: () => search ? moviesApi.list({ search }) : moviesApi.list({ status: 'now-showing', limit: 12 }),
  });
  const upcomingQ = useQuery({
    queryKey: ['movies', 'upcoming'],
    queryFn: () => moviesApi.list({ status: 'upcoming', limit: 12 }),
    enabled: !search,
  });

  const trending: any[] = nowShowing.data?.movies ?? [];
  const upcoming: any[] = upcomingQ.data?.movies ?? [];
  const heroes = (trending.length ? trending : upcoming).filter((m) => m?.backdropUrl || m?.posterUrl).slice(0, HERO_COUNT);

  return (
    <div className="space-y-10 pb-16">
      <SEO title={PAGE_META.HOME.TITLE} description={PAGE_META.HOME.DESCRIPTION} />

      {search ? (
        <Row title={`Results for “${search}”`} loading={nowShowing.isLoading} error={nowShowing.error} onRetry={() => nowShowing.refetch()}
          movies={trending} emptyText="No movies match your search" />
      ) : (
        <>
          {nowShowing.isLoading ? <Skeleton className="-mx-4 h-56 rounded-none sm:mx-0 sm:h-72 sm:rounded-card" />
            : heroes.length > 0 && <HeroCarousel movies={heroes} />}
          <Row title="Now showing" viewAll="/movies" loading={nowShowing.isLoading} error={nowShowing.error} onRetry={() => nowShowing.refetch()}
            movies={trending} emptyText="Nothing is showing right now" />
          <Row title="Coming soon" viewAll="/movies?status=upcoming" loading={upcomingQ.isLoading} error={upcomingQ.error} onRetry={() => upcomingQ.refetch()}
            movies={upcoming} emptyText="No upcoming releases yet" />
        </>
      )}
    </div>
  );
};

const HeroCarousel = ({ movies }: { movies: any[] }) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = movies.length;
  const movie = movies[Math.min(index, count - 1)];

  useEffect(() => {
    if (paused || count < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), HERO_INTERVAL);
    return () => clearInterval(t);
  }, [paused, count]);

  if (!movie) return null;
  const go = (d: number) => setIndex((i) => (i + d + count) % count);

  return (
    <section aria-roledescription="carousel" aria-label="Featured movies"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      className="relative -mx-4 overflow-hidden border-y border-line bg-surface sm:mx-0 sm:rounded-card sm:border">
      <img src={movie.backdropUrl || movie.posterUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-background via-background/80 to-background/10" />
      <div className="relative flex h-56 max-w-xl flex-col justify-end gap-2 p-5 sm:h-72 sm:p-8">
        <h2 className="text-2xl font-semibold leading-tight text-ink sm:text-3xl">{movie.title}</h2>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {movie.rating ? <span className="flex items-center gap-1 text-ink"><Star size={12} className="fill-amber-400 text-amber-400" aria-hidden />{Number(movie.rating).toFixed(1)}</span> : null}
          {[movie.certification, Array.isArray(movie.genres) ? movie.genres.slice(0, 2).join(', ') : null].filter(Boolean).join(' · ')}
        </p>
        {movie.description && <p className="line-clamp-2 hidden text-sm text-ink/80 sm:block">{movie.description}</p>}
        <div className="pt-1">
          <Link to={`/movie/${movie._id}`} className={buttonClass('primary', 'sm')}>
            {movie.showStatus === 'upcoming' ? 'View details' : 'Book tickets'}
          </Link>
        </div>
      </div>
      {count > 1 && (
        <div className="absolute bottom-3 right-3 flex items-center gap-1">
          <IconButton size="sm" variant="secondary" label="Previous movie" onClick={() => go(-1)}><ChevronLeft size={16} /></IconButton>
          <span className="px-1 text-xs tabular-nums text-ink">{index + 1}/{count}</span>
          <IconButton size="sm" variant="secondary" label="Next movie" onClick={() => go(1)}><ChevronRight size={16} /></IconButton>
        </div>
      )}
    </section>
  );
};

const Row = ({ title, movies, loading, error, onRetry, emptyText, viewAll }: {
  title: string; movies: any[]; loading: boolean; error: unknown; onRetry: () => void; emptyText: string; viewAll?: string;
}) => (
  <section className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {viewAll && movies.length > 0 && <Link to={viewAll} className="text-sm font-medium text-primary hover:underline">View all</Link>}
    </div>
    {loading ? (
      <div className="no-scrollbar -mx-4 flex gap-4 overflow-hidden px-4 sm:mx-0 sm:px-0">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-[2/3] w-36 shrink-0 rounded-card sm:w-44" />)}
      </div>
    ) : (
      <QueryState isLoading={false} error={error} onRetry={onRetry}>
        {movies.length === 0 ? (
          <EmptyState className="rounded-card border border-dashed border-line" icon={<Film className="h-5 w-5" aria-hidden />} title={emptyText} />
        ) : (
          <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
            {movies.map((m) => <div key={m._id} className="w-36 shrink-0 snap-start sm:w-44"><MovieCard movie={m} /></div>)}
          </div>
        )}
      </QueryState>
    )}
  </section>
);
