import { useQuery } from '@tanstack/react-query';
import { BarChart3, Film, Star, CalendarCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { bookingsApi } from '../../../services/api/index.js';
import { SEO } from '../../../components/common/SEO.js';
import { PageHeader, Panel, StatCard, QueryState, buttonClass } from '../../../components/ui/index.js';
import { groupBookings } from '../../../utils/groupBookings.js';

export const UserStats = () => {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['bookings', 'mine', 'stats'],
    queryFn: () => bookingsApi.getMyBookings(),
  });

  // Same grouping as My tickets; skip records whose showtime is no longer populated.
  const groups: any[] = groupBookings((data?.bookings ?? []).filter((b: any) => b?.showtimeId && typeof b.showtimeId === 'object'));
  const bookingCount = groups.length;
  const now = Date.now();
  const upcoming = groups.filter((g) => new Date(g.showtimeId?.startTime ?? 0).getTime() >= now).length;

  return (
    <>
      <SEO title="Activity Stats" description="Check your movie watching statistics and loyalty points." />
      <PageHeader title="Your activity" description="The movies you’ve booked and the points you’ve earned." icon={<BarChart3 className="h-5 w-5" />} />
      <QueryState isLoading={isLoading} error={error} onRetry={() => refetch()}>
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard label="Bookings" value={bookingCount} icon={<Film className="h-4 w-4" />} />
          <StatCard label="Upcoming shows" value={upcoming} icon={<CalendarCheck className="h-4 w-4" />} />
          <StatCard label="Loyalty points" value={bookingCount * 120} hint="120 points per booking" icon={<Star className="h-4 w-4" />} />
        </div>
        <Panel title="Movie streak" description={bookingCount ? `You’ve booked ${bookingCount} ${bookingCount === 1 ? 'show' : 'shows'} so far.` : 'Book your first show to start a streak.'}
          actions={<Link to="/user/bookings" className={buttonClass('secondary', 'sm')}>My tickets</Link>}>
          <div className="flex gap-2" aria-hidden>
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={`h-3 flex-1 rounded-full ${i <= Math.min(bookingCount, 5) ? 'bg-primary' : 'bg-ink/10'}`} />
            ))}
          </div>
        </Panel>
      </QueryState>
    </>
  );
};
