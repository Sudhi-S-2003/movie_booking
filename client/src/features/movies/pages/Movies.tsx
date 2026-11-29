import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MOVIES_DEFAULTS, useMoviesStore, type MoviesFilters } from '../../../store/browseStore.js';
import { moviesApi } from '../../../services/api/index.js';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_META } from '../../../constants/seo.constants.js';
import { BrowseLayout } from '../../../components/layout/BrowseLayout.js';
import { useDebounce } from '../../../hooks/useDebounce.js';
import { FilterBar } from '../components/browse/FilterBar.js';
import { MovieCard } from '../components/browse/MovieCard.js';
import { PaginationBar } from '../components/browse/PaginationBar.js';

const STATUS_OPTIONS = [
  { value: '',            label: 'All movies'  },
  { value: 'now-showing', label: 'Now showing' },
  { value: 'upcoming',    label: 'Coming soon' },
  { value: 'archived',    label: 'Classics'    },
];
const STATUS_LABEL = Object.fromEntries(STATUS_OPTIONS.map((o) => [o.value, o.label]));

const GRID = 'grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';

/** URL ⇄ filters. `status=all` in the URL means "every status" ('' in the store). */
const fromParams = (p: URLSearchParams): MoviesFilters => {
  const status = p.get('status');
  return {
    status: status === 'all' ? '' : STATUS_OPTIONS.some((o) => o.value === status) ? status! : MOVIES_DEFAULTS.status,
    genre: p.get('genre') ?? '',
    language: p.get('language') ?? '',
    search: p.get('q') ?? '',
  };
};
const toParams = (f: MoviesFilters, page: number): URLSearchParams => {
  const p = new URLSearchParams();
  if (f.search.trim()) p.set('q', f.search.trim());
  if (f.status !== MOVIES_DEFAULTS.status) p.set('status', f.status || 'all');
  if (f.genre) p.set('genre', f.genre);
  if (f.language) p.set('language', f.language);
  if (page > 1) p.set('page', String(page));
  return p;
};

export const Movies = () => {
  const { movies, filters, page, pagination, loading, setFilters, setPage, resetFilters, fetch } =
    useMoviesStore();
  const [params, setParams] = useSearchParams();

  // The URL is the source of truth on arrival (deep links like /movies?status=upcoming, refresh, back button).
  const hydrated = useRef(false);
  useEffect(() => {
    const fromUrl = fromParams(params);
    const urlPage = Math.max(1, Number(params.get('page')) || 1);
    setFilters(fromUrl);
    if (urlPage > 1) setPage(urlPage);
    hydrated.current = true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // …then filters drive the URL (replace, so typing doesn't fill the history).
  useEffect(() => {
    if (!hydrated.current) return;
    const next = toParams(filters, page);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  // Genres and languages come from the catalog itself, so every value in the data can be picked.
  const facets = useQuery({ queryKey: ['movie-facets'], queryFn: () => moviesApi.facets(), staleTime: 5 * 60_000 });
  const genreOptions = useMemo(
    () => [{ value: '', label: 'All genres' }, ...(facets.data?.genres ?? []).map((g) => ({ value: g, label: g }))],
    [facets.data],
  );
  const languageOptions = useMemo(
    () => [{ value: '', label: 'All languages' }, ...(facets.data?.languages ?? []).map((l) => ({ value: l, label: l }))],
    [facets.data],
  );

  // Search is typed locally and pushed to the store debounced, so we don't fetch per keystroke.
  // A search looks across every status unless the visitor picked one: searching for a classic
  // while "Now showing" is selected would otherwise find nothing.
  const statusChosen = useRef(false);
  const [search, setSearch] = useState(filters.search);
  const debouncedSearch = useDebounce(search, 350);
  useEffect(() => {
    if (debouncedSearch === filters.search) return;
    const widen = debouncedSearch.trim() && !statusChosen.current && filters.status === MOVIES_DEFAULTS.status;
    setFilters({ search: debouncedSearch, ...(widen ? { status: '' } : {}) });
  }, [debouncedSearch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSearch(filters.search); }, [filters.search]);

  useEffect(() => { if (hydrated.current) void fetch(); }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { statusChosen.current = false; setSearch(''); resetFilters(); };

  const active = [filters.status !== MOVIES_DEFAULTS.status, !!filters.genre, !!filters.language, !!filters.search.trim()].some(Boolean);
  const emptyMessage = filters.search.trim()
    ? `No movies match “${filters.search.trim()}”${filters.status ? ` in ${STATUS_LABEL[filters.status]}` : ''}${filters.genre ? ` · ${filters.genre}` : ''}${filters.language ? ` · ${filters.language}` : ''}`
    : 'No movies match these filters';

  return (
    <>
      <SEO title={PAGE_META.MOVIES.TITLE} description={PAGE_META.MOVIES.DESCRIPTION} />
      <BrowseLayout
        title="Browse"
        titleHighlight="Movies"
        subtitle="Search by title, actor, director or genre."
        loading={loading}
        isEmpty={!loading && movies.length === 0}
        emptyMessage={emptyMessage}
        onReset={reset}
        skeletonCount={12}
        skeletonClassName="aspect-[2/3] rounded-card"
        gridClassName={GRID}
        filterBar={
          <FilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Title, actor, director…"
            selects={[
              { value: filters.status, onChange: (v) => { statusChosen.current = true; setFilters({ status: v }); }, options: STATUS_OPTIONS, label: 'Status' },
              { value: filters.genre, onChange: (v) => setFilters({ genre: v }), options: genreOptions, label: 'Genre' },
              { value: filters.language, onChange: (v) => setFilters({ language: v }), options: languageOptions, label: 'Language' },
            ]}
            right={
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted tabular-nums" aria-live="polite">
                  {loading && !movies.length ? 'Searching…' : `${pagination?.total ?? movies.length} result${(pagination?.total ?? movies.length) === 1 ? '' : 's'}`}
                </span>
                {active && (
                  <button type="button" onClick={reset} className="text-xs font-medium text-primary hover:underline">
                    Clear
                  </button>
                )}
              </div>
            }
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
