import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Globe, MapPin } from 'lucide-react';
import { useBookingStore } from '../../store/bookingStore.js';
import { theatresApi } from '../../services/api/theatres.api.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { Button, Drawer, EmptyState, ListOption, SearchInput, Skeleton } from '../ui/index.js';

interface CitySelectorProps {
  isOpen: boolean;
  onClose: () => void;
}

const PAGE_SIZE = 15;

/**
 * City picker drawer. Server-side search (debounced 300ms, stale responses
 * ignored) with "Load more" pagination.
 */
export const CitySelector: React.FC<CitySelectorProps> = ({ isOpen, onClose }) => {
  const { selectedCity, setCity } = useBookingStore();
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query.trim(), 300);
  const [cities, setCities] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const requestId = useRef(0);

  const load = useCallback(async (q: string, pageNum: number) => {
    const id = ++requestId.current;
    setStatus('loading');
    try {
      const res = await theatresApi.getCities({ q, page: pageNum, limit: PAGE_SIZE });
      if (id !== requestId.current) return; // a newer search replaced this one
      setCities((prev) => (pageNum > 1 ? [...prev, ...res.cities] : res.cities));
      setHasMore(res.pagination.page < res.pagination.totalPages);
      setPage(pageNum);
      setStatus('idle');
    } catch {
      if (id === requestId.current) setStatus('error');
    }
  }, []);

  useEffect(() => { if (isOpen) void load(debounced, 1); }, [isOpen, debounced, load]);
  useEffect(() => { if (!isOpen) setQuery(''); }, [isOpen]);

  const choose = (city: string) => { setCity(city); onClose(); };
  const firstLoad = status === 'loading' && page === 1 && cities.length === 0;

  return (
    <Drawer open={isOpen} onClose={onClose} title="Choose your city" description="See cinemas and showtimes near you." width="sm">
      <div className="space-y-4">
        <SearchInput value={query} onChange={setQuery} placeholder="Search cities…" autoFocus />

        <ListOption
          selected={!selectedCity}
          onClick={() => choose('')}
          icon={<Globe className="h-4 w-4" aria-hidden />}
          title="All cities"
          description="Show everything, anywhere"
          trailing={!selectedCity ? <Check className="h-4 w-4 text-primary" aria-hidden /> : undefined}
        />

        <div>
          <p className="mb-2 px-1 text-xs font-medium text-muted">{debounced ? 'Results' : 'Cities'}</p>
          {firstLoad ? (
            <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : status === 'error' && cities.length === 0 ? (
            <EmptyState title="Couldn't load cities" description="Check your connection and try again." action={<Button variant="secondary" size="sm" onClick={() => void load(debounced, 1)}>Try again</Button>} />
          ) : cities.length === 0 ? (
            <EmptyState icon={<MapPin className="h-5 w-5" aria-hidden />} title={debounced ? `No cities match "${debounced}"` : 'No cities yet'} description={debounced ? 'Try a different spelling.' : 'Cities appear here once cinemas are added.'} />
          ) : (
            <div className="space-y-1">
              {cities.map((city) => (
                <ListOption
                  key={city}
                  selected={selectedCity === city}
                  onClick={() => choose(city)}
                  icon={<MapPin className="h-4 w-4" aria-hidden />}
                  title={<span className="capitalize">{city}</span>}
                  trailing={selectedCity === city ? <Check className="h-4 w-4 text-primary" aria-hidden /> : undefined}
                />
              ))}
              {hasMore && (
                <Button variant="ghost" size="sm" block loading={status === 'loading'} onClick={() => void load(debounced, page + 1)}>
                  Show more cities
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};
