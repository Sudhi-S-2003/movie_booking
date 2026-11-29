import { Link, useParams } from 'react-router-dom';
import { useState, type ReactNode } from 'react';
import { Star, Share2, Clock, ThumbsUp, Bookmark, BookmarkCheck, CalendarX2 } from 'lucide-react';
import { useBookingStore } from '../../../store/bookingStore.js';
import { DateSelector } from '../../../components/ui/DateSelector.js';
import { Button, EmptyState, IconButton, Skeleton, Tabs } from '../../../components/ui/index.js';
import { useMovieDetails } from '../../../hooks/useMovieDetails.js';
import { useMovieInteractions } from '../../../hooks/useMovieInteractions.js';
import { formatCountCompact } from '../../../utils/format.js';
import { toast } from '../../../utils/toast.js';
import { ReviewSection } from '../components/review/ReviewSection.js';
import { FilterBar } from '../components/browse/FilterBar.js';
import { PaginationBar } from '../components/browse/PaginationBar.js';
import { TheatreShowtimeCard } from '../components/detail/TheatreShowtimeCard.js';
import { SEO } from '../../../components/common/SEO.js';

type Tab = 'showtimes' | 'reviews';

const youtubeId = (url: string) => url.split('v=')[1]?.split('&')[0] || url.split('/').pop() || '';

const Chip = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink">{children}</span>
);

interface Person { name: string; sub?: string; img?: string }

export const MovieDetails = () => {
  const { id } = useParams();
  const { selectedCity } = useBookingStore();
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0] || '');
  const [tab, setTab] = useState<Tab>('showtimes');

  const {
    movie, groupedShowtimes, movieLoading, showtimesLoading, pagination,
    searchQuery, setSearchQuery, setPage, isInterested, isWatchlisted,
  } = useMovieDetails(id, selectedCity, selectedDate);
  const { toggleInterest, toggleWatchlist, isTogglingInterest, isTogglingWatchlist } = useMovieInteractions(id);

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch { toast.error('Could not update. Please try again.'); }
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: movie?.title ?? 'Movie', url });
      else { await navigator.clipboard.writeText(url); toast.success('Link copied'); }
    } catch { /* cancelled */ }
  };

  if (movieLoading) {
    return (
      <div className="mx-auto flex max-w-6xl gap-6 py-8">
        <Skeleton className="hidden aspect-[2/3] w-48 rounded-card sm:block" />
        <div className="flex-1 space-y-3"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-20 w-full" /></div>
      </div>
    );
  }
  if (!movie) {
    return <EmptyState title="Movie not found" description="It may have been removed." action={<Link to="/movies" className="text-sm font-medium text-primary">Browse movies</Link>} />;
  }

  const upcoming = movie.showStatus === 'upcoming';
  const rawLangs = (movie as { languages?: unknown }).languages;
  const languages: string[] = Array.isArray(rawLangs) && rawLangs.length ? rawLangs.map(String) : movie.language ? [movie.language] : [];
  const theatres = Object.values(groupedShowtimes ?? {});
  const people: Person[] = [
    ...(movie.cast ?? []).map((m: any): Person => ({ name: m?.name, sub: m?.role, img: m?.profileUrl })),
    ...(movie.crew ?? []).map((m: any): Person => ({ name: m?.name, sub: m?.job })),
  ].filter((p) => !!p.name);

  const changeDate = (d: string) => { setSelectedDate(d); setPage(1); };

  return (
    <div className="pb-16">
      <SEO title={movie.title} description={movie.description} ogImage={movie.posterUrl} ogType="video.movie" />

      {/* Hero */}
      <section className="relative -mx-4 overflow-hidden border-b border-line sm:-mx-6 lg:-mx-8">
        {movie.backdropUrl && <img src={movie.backdropUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/85 to-background/50" />
        <div className="relative mx-auto flex max-w-6xl gap-6 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          <div className="hidden w-44 shrink-0 sm:block md:w-52">
            <div className="aspect-[2/3] overflow-hidden rounded-card border border-line bg-surface-2">
              {movie.posterUrl && <img src={movie.posterUrl} alt={`${movie.title} poster`} className="h-full w-full object-cover" />}
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-4">
            <h1 className="text-2xl font-semibold leading-tight text-ink sm:text-4xl">{movie.title}</h1>
            <div className="flex flex-wrap items-center gap-2">
              {upcoming ? (
                <Chip><ThumbsUp size={12} aria-hidden /> {formatCountCompact(movie.interestedUsers?.length ?? 0)} interested</Chip>
              ) : (
                <Chip><Star size={12} className="fill-amber-400 text-amber-400" aria-hidden /> {movie.rating ? `${Number(movie.rating).toFixed(1)}/10` : 'Not rated yet'}</Chip>
              )}
              {movie.certification && <Chip>{movie.certification}</Chip>}
              {movie.duration ? <Chip><Clock size={12} aria-hidden /> {Math.floor(movie.duration / 60)}h {movie.duration % 60}m</Chip> : null}
              {languages.length > 0 && <Chip>{languages.join(', ')}</Chip>}
            </div>
            {movie.genres?.length ? <p className="text-sm text-muted">{movie.genres.join(' · ')}</p> : null}
            {movie.description && <p className="max-w-2xl text-sm leading-relaxed text-ink/90">{movie.description}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {upcoming ? (
                <Button variant={isInterested ? 'secondary' : 'primary'} loading={isTogglingInterest} onClick={() => run(toggleInterest)}>
                  <ThumbsUp size={16} aria-hidden /> {isInterested ? 'Interested' : 'I’m interested'}
                </Button>
              ) : (
                <Button onClick={() => { setTab('showtimes'); document.getElementById('showtimes-section')?.scrollIntoView({ behavior: 'smooth' }); }}>
                  Book tickets
                </Button>
              )}
              <IconButton variant="secondary" label={isWatchlisted ? 'Remove from watchlist' : 'Add to watchlist'} disabled={isTogglingWatchlist} onClick={() => run(toggleWatchlist)}>
                {isWatchlisted ? <BookmarkCheck size={18} className="text-primary" /> : <Bookmark size={18} />}
              </IconButton>
              <IconButton variant="secondary" label="Share" onClick={share}><Share2 size={18} /></IconButton>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl space-y-10 pt-8">
        {people.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-ink">Cast and crew</h2>
            <div className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
              {people.map((m, i) => (
                <div key={i} className="flex w-24 shrink-0 flex-col items-center text-center">
                  <div className="h-16 w-16 overflow-hidden rounded-full border border-line bg-surface-2">
                    {m.img ? <img src={m.img} alt="" className="h-full w-full object-cover" loading="lazy" />
                      : <span className="flex h-full w-full items-center justify-center text-sm font-medium text-muted">{m.name.charAt(0)}</span>}
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs font-medium text-ink">{m.name}</p>
                  {m.sub && <p className="line-clamp-1 text-xs text-muted">{m.sub}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {movie.trailerUrl && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-ink">Trailer</h2>
            <div className="aspect-video max-w-3xl overflow-hidden rounded-card border border-line bg-surface-2">
              <iframe className="h-full w-full" src={`https://www.youtube.com/embed/${youtubeId(movie.trailerUrl)}`} title={`${movie.title} trailer`}
                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen loading="lazy" />
            </div>
          </section>
        )}

        <section id="showtimes-section" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <Tabs<Tab> label="Movie sections" value={tab} onChange={setTab} className="flex-1"
              tabs={[{ value: 'showtimes', label: 'Showtimes' }, { value: 'reviews', label: 'Reviews' }]} />
            {tab === 'reviews' && <Link to={`/movie/${id}/reviews`} className="pb-2 text-sm font-medium text-primary hover:underline">View all reviews</Link>}
          </div>

          {tab === 'showtimes' ? (
            <div className="space-y-4">
              <DateSelector selectedDate={selectedDate} onDateChange={changeDate} />
              <FilterBar searchPlaceholder="Search cinemas…" searchValue={searchQuery} onSearchChange={setSearchQuery}
                right={selectedCity ? <span className="text-xs text-muted">Cinemas in {selectedCity}</span> : undefined} />
              {showtimesLoading ? (
                <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-card" />)}</div>
              ) : theatres.length > 0 ? (
                <div className="space-y-3">
                  {theatres.map((theatre) => (
                    <TheatreShowtimeCard key={theatre.id} theatre={theatre} currentMovieId={id} date={selectedDate} />
                  ))}
                </div>
              ) : (
                <EmptyState className="rounded-card border border-dashed border-line bg-surface"
                  icon={<CalendarX2 className="h-5 w-5" aria-hidden />}
                  title={searchQuery ? 'No cinemas match your search' : 'No shows on this date'}
                  description={searchQuery ? 'Try a different cinema name.' : 'Try another day.'}
                  {...(searchQuery ? { action: <Button variant="secondary" size="sm" onClick={() => setSearchQuery('')}>Clear search</Button> } : {})} />
              )}
              {pagination && pagination.totalPages > 1 && <PaginationBar pagination={pagination} onChange={setPage} />}
            </div>
          ) : (
            <ReviewSection targetId={id!} targetType="Movie" targetName={movie.title} />
          )}
        </section>
      </div>
    </div>
  );
};
