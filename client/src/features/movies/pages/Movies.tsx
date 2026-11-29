import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMoviesStore } from '../../../store/browseStore.js';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_META } from '../../../constants/seo.constants.js';
import { BrowseLayout } from '../../../components/layout/BrowseLayout.js';
import { useDebounce } from '../../../hooks/useDebounce.js';
import { FilterBar } from '../components/browse/FilterBar.js';
import { MovieCard } from '../components/browse/MovieCard.js';
import { PaginationBar } from '../components/browse/PaginationBar.js';

const GENRES = ['Action','Sci-Fi','Adventure','Drama','Crime','Fantasy','Animation','Romance','Thriller','Horror','Comedy','Biographical','Historical','Survival','Superhero','Sports','Musical','Dark Comedy','Folklore','Period'];

const STATUS_OPTIONS = [
  { value: 'now-showing', label: 'Now showing' },
  { value: 'upcoming',    label: 'Coming soon' },
  { value: 'archived',    label: 'Classics'    },
];

const GENRE_OPTIONS = [
  { value: '', label: 'All genres' },
  ...GENRES.map((g) => ({ value: g, label: g })),
];

const GRID = 'grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';

export const Movies = () => {
  const { movies, filters, page, pagination, loading, setFilters, setPage, resetFilters, fetch } =
    useMoviesStore();

  // Deep links like /movies?status=upcoming (Home "View all") preselect the status filter once.
  const [params] = useSearchParams();
  useEffect(() => {
    const s = params.get('status');
    if (s && STATUS_OPTIONS.some((o) => o.value === s) && s !== filters.status) setFilters({ status: s });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Search is typed locally and pushed to the store debounced, so we don't fetch per keystroke.
  const [search, setSearch] = useState(filters.search);
  const debouncedSearch = useDebounce(search, 400);
  useEffect(() => {
    if (debouncedSearch !== filters.search) setFilters({ search: debouncedSearch });
  }, [debouncedSearch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSearch(filters.search); }, [filters.search]);

  useEffect(() => { fetch(); }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { setSearch(''); resetFilters(); };

  return (
    <>
      <SEO title={PAGE_META.MOVIES.TITLE} description={PAGE_META.MOVIES.DESCRIPTION} />
      <BrowseLayout
        title="Browse"
        titleHighlight="Movies"
        subtitle="Find films and showtimes near you."
        loading={loading}
        isEmpty={!loading && movies.length === 0}
        emptyMessage="No movies match these filters"
        onReset={reset}
        skeletonCount={12}
        skeletonClassName="aspect-[2/3] rounded-card"
        gridClassName={GRID}
        filterBar={
          <FilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search movies…"
            selects={[
              { value: filters.status, onChange: (v) => setFilters({ status: v }), options: STATUS_OPTIONS, label: 'Status' },
              { value: filters.genre, onChange: (v) => setFilters({ genre: v }), options: GENRE_OPTIONS, label: 'Genre' },
            ]}
            right={<span className="text-xs text-muted tabular-nums">{pagination?.total ?? movies.length} results</span>}
          />
        }
        pagination={pagination && pagination.totalPages > 1 ? <PaginationBar pagination={pagination} onChange={setPage} /> : undefined}
      >
        <div className={GRID}>
          {movies.map((movie) => <MovieCard key={movie._id} movie={movie} />)}
        </div>
      </BrowseLayout>
    </>
  );
};
