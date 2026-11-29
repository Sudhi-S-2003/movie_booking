import { useParams, Link } from 'react-router-dom';
import { useState } from 'react';
import { MapPin, ExternalLink, CalendarX2 } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { useTheatreDetails } from '../../../hooks/useTheatreDetails.js';
import { DateSelector } from '../../../components/ui/DateSelector.js';
import { Button, EmptyState, Skeleton, Tabs, buttonClass } from '../../../components/ui/index.js';
import { ReviewSection } from '../components/review/ReviewSection.js';
import { FilterBar } from '../components/browse/FilterBar.js';
import { PaginationBar } from '../components/browse/PaginationBar.js';
import { MovieShowtimeCard } from '../components/detail/MovieShowtimeCard.js';

type Tab = 'showtimes' | 'reviews';

export const TheatreDetails = () => {
  const { id } = useParams();
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0] || '');
  const [tab, setTab] = useState<Tab>('showtimes');

  const { theatre, moviesWithShowtimes, theatreLoading, showtimesLoading, pagination, searchQuery, setSearchQuery, setPage } =
    useTheatreDetails(id, selectedDate);

  if (theatreLoading) {
    return <div className="space-y-3 py-8"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-24 w-full rounded-card" /></div>;
  }
  if (!theatre) {
    return <EmptyState title="Cinema not found" description="It may have been removed." action={<Link to="/theatres" className="text-sm font-medium text-primary">Browse cinemas</Link>} />;
  }

  const amenities: string[] = Array.isArray(theatre.amenities) ? theatre.amenities : [];
  const movies = Object.values(moviesWithShowtimes ?? {}) as any[];
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([theatre.name, theatre.address, theatre.city].filter(Boolean).join(', '))}`;

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-16 pt-2">
      <SEO title={theatre.name} description={`Book tickets at ${theatre.name}, ${theatre.city}. Check showtimes and amenities.`} />

      <header className="space-y-3 border-b border-line pb-6">
        <h1 className="text-2xl font-semibold text-ink sm:text-[1.75rem]">{theatre.name}</h1>
        <p className="flex items-start gap-1.5 text-sm text-muted">
          <MapPin size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{[theatre.address, theatre.city].filter(Boolean).join(', ')}</span>
        </p>
        {amenities.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Amenities">
            {amenities.map((a) => <li key={a} className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs text-ink">{a}</li>)}
          </ul>
        )}
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'sm')}>
          Get directions <ExternalLink size={14} aria-hidden />
        </a>
      </header>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <Tabs<Tab> label="Cinema sections" value={tab} onChange={setTab} className="flex-1"
            tabs={[{ value: 'showtimes', label: 'Movies and showtimes' }, { value: 'reviews', label: 'Reviews' }]} />
          {tab === 'reviews' && <Link to={`/theatre/${id}/reviews`} className="pb-2 text-sm font-medium text-primary hover:underline">View all reviews</Link>}
        </div>

        {tab === 'showtimes' ? (
          <div className="space-y-4">
            <DateSelector selectedDate={selectedDate} onDateChange={(d) => { setSelectedDate(d); setPage(1); }} />
            <FilterBar searchPlaceholder="Search movies playing here…" searchValue={searchQuery} onSearchChange={setSearchQuery} />
            {showtimesLoading ? (
              <div className="space-y-3">{[1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-card" />)}</div>
            ) : movies.length > 0 ? (
              <div className="space-y-3">
                {movies.map((movie) => <MovieShowtimeCard key={movie.id} movie={movie} date={selectedDate} />)}
              </div>
            ) : (
              <EmptyState className="rounded-card border border-dashed border-line bg-surface"
                icon={<CalendarX2 className="h-5 w-5" aria-hidden />}
                title={searchQuery ? 'No movies match your search' : 'No shows on this date'}
                description={searchQuery ? 'Try a different title.' : 'Try another day.'}
                {...(searchQuery ? { action: <Button variant="secondary" size="sm" onClick={() => setSearchQuery('')}>Clear search</Button> } : {})} />
            )}
            {pagination && pagination.totalPages > 1 && <PaginationBar pagination={pagination} onChange={setPage} />}
          </div>
        ) : (
          <ReviewSection targetId={id!} targetType="Theatre" targetName={theatre.name} />
        )}
      </section>
    </div>
  );
};
