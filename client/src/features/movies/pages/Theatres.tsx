import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { useTheatresStore } from '../../../store/browseStore.js';
import { useBookingStore } from '../../../store/bookingStore.js';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_META } from '../../../constants/seo.constants.js';
import { BrowseLayout } from '../../../components/layout/BrowseLayout.js';
import { useDebounce } from '../../../hooks/useDebounce.js';
import { FilterBar } from '../components/browse/FilterBar.js';
import { TheatreCard } from '../components/browse/TheatreCard.js';
import { PaginationBar } from '../components/browse/PaginationBar.js';

const GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3';

export const Theatres = () => {
  const { theatres, filters, page, pagination, loading, setFilters, setPage, resetFilters, fetch } =
    useTheatresStore();
  const { selectedCity } = useBookingStore();

  const [search, setSearch] = useState(filters.search);
  const debouncedSearch = useDebounce(search, 400);
  useEffect(() => {
    if (debouncedSearch !== filters.search) setFilters({ search: debouncedSearch });
  }, [debouncedSearch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSearch(filters.search); }, [filters.search]);

  // Re-fetch when city (navbar), debounced search, or page changes
  useEffect(() => { fetch(selectedCity); }, [selectedCity, filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { setSearch(''); resetFilters(); };

  return (
    <>
      <SEO title={PAGE_META.CINEMAS.TITLE} description={PAGE_META.CINEMAS.DESCRIPTION} />
      <BrowseLayout
        title="Find"
        titleHighlight="Cinemas"
        subtitle="Find cinemas near you and see what’s playing."
        loading={loading}
        isEmpty={!loading && theatres.length === 0}
        emptyMessage={selectedCity ? `No cinemas found in ${selectedCity}` : 'No cinemas match your search'}
        onReset={reset}
        skeletonCount={6}
        skeletonClassName="h-36 rounded-card"
        gridClassName={GRID}
        filterBar={
          <FilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search by cinema name or brand…"
            right={selectedCity ? (
              <span className="flex items-center gap-1.5 whitespace-nowrap text-sm text-ink">
                <MapPin size={14} className="text-primary" aria-hidden /> {selectedCity}
              </span>
            ) : undefined}
          />
        }
        pagination={pagination && pagination.totalPages > 1 ? <PaginationBar pagination={pagination} onChange={setPage} /> : undefined}
      >
        <div className={GRID}>
          {theatres.map((theatre) => <TheatreCard key={theatre._id} theatre={theatre} />)}
        </div>
      </BrowseLayout>
    </>
  );
};
