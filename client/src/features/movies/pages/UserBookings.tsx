import { useState, useEffect, useMemo, useCallback } from 'react';
import { Ticket, Download, MapPin, CalendarDays } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { toPng } from 'html-to-image';
import { bookingsApi } from '../../../services/api/index.js';
import { Link } from 'react-router-dom';
import { SEO } from '../../../components/common/SEO.js';
import { Badge, Button, EmptyState, PageHeader, QueryState, Skeleton, Tabs, buttonClass } from '../../../components/ui/index.js';
import { groupBookings } from '../../../utils/groupBookings.js';
import { toast } from '../../../utils/toast.js';
import { NotificationSetup } from '../../../components/notifications/NotificationSetup.js';

type Tab = 'upcoming' | 'past';

const obj = (v: unknown): Record<string, any> | null => (v && typeof v === 'object' ? (v as Record<string, any>) : null);

const seatLabel = (s: unknown): string => {
  const o = obj(s);
  if (!o) return String(s ?? '');
  return o.label ?? (o.row !== undefined && o.number !== undefined ? `${o.row}${o.number}` : o._id ?? '');
};

export const UserBookings = () => {
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    bookingsApi.getMyBookings()
      // groupBookings needs a populated showtime; drop records whose showtime was deleted.
      .then((res) => setBookings(groupBookings((res.bookings ?? []).filter((b: any) => obj(b?.showtimeId)))))
      .catch(setError)
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const { upcoming, past } = useMemo(() => {
    const now = Date.now();
    const time = (b: any) => new Date(b.showtimeId?.startTime ?? 0).getTime();
    const sorted = [...bookings].sort((a, b) => time(a) - time(b));
    return {
      upcoming: sorted.filter((b) => time(b) >= now),
      past: sorted.filter((b) => time(b) < now).reverse(),
    };
  }, [bookings]);

  const handleDownload = async (id: string, movieTitle: string) => {
    const element = document.getElementById(`booking-card-${id}`);
    if (!element) return;
    setDownloadingId(id);
    try {
      const dataUrl = await toPng(element, { backgroundColor: '#000000', style: { borderRadius: '0' } });
      const link = document.createElement('a');
      link.download = `Ticket-${movieTitle.replace(/\s+/g, '-')}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      toast.error('Could not download the ticket. Please try again.');
    } finally {
      setDownloadingId(null);
    }
  };

  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <>
      <SEO title="My Tickets" description="View and download your active movie tickets and booking details." />
      <PageHeader
        title="My tickets"
        description="Show the QR code at the cinema or download a copy."
        icon={<Ticket className="h-5 w-5" />}
        actions={<><NotificationSetup /><Link to="/" className={buttonClass('secondary')}>Book another movie</Link></>}
      />

      <Tabs<Tab> label="Ticket filter" value={tab} onChange={setTab} className="mb-4"
        tabs={[{ value: 'upcoming', label: 'Upcoming', count: upcoming.length }, { value: 'past', label: 'Past', count: past.length }]} />

      {loading ? (
        <div className="space-y-3">{[1, 2].map((i) => <Skeleton key={i} className="h-44 rounded-card" />)}</div>
      ) : (
        <QueryState isLoading={false} error={error} onRetry={load} isEmpty={false}>
          {list.length === 0 ? (
            <EmptyState className="rounded-card border border-dashed border-line bg-surface"
              icon={<Ticket className="h-5 w-5" aria-hidden />}
              title={tab === 'upcoming' ? 'No upcoming tickets' : 'No past tickets'}
              description={tab === 'upcoming' ? 'Pick a movie and your bookings will show up here.' : 'Shows you have attended will appear here.'}
              {...(tab === 'upcoming' ? { action: <Link to="/movies" className={buttonClass('primary', 'sm')}>Browse movies</Link> } : {})} />
          ) : (
            <div className="space-y-3">
              {list.map((booking) => {
                const st = obj(booking.showtimeId) ?? {};
                const movie = obj(st.movieId) ?? {};
                const theatre = obj(st.theatreId) ?? {};
                const screen = obj(st.screenId);
                const start = st.startTime ? new Date(st.startTime) : null;
                const isPast = tab === 'past';
                const title: string = movie.title ?? 'Movie';
                const ticketUrl = `/ticket/${booking._id}?sig=${booking.signature}`;
                return (
                  <article key={booking._id} id={`booking-card-${booking._id}`}
                    className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-stretch sm:p-5">
                    <div className="flex min-w-0 flex-1 gap-4">
                      <div className="aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-ui border border-line bg-surface-2 sm:w-24">
                        {movie.posterUrl && <img src={movie.posterUrl} alt="" className="h-full w-full object-cover" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-base font-semibold text-ink">{title}</h3>
                          <Badge value={isPast ? 'closed' : 'active'} label={isPast ? 'Completed' : 'Confirmed'} />
                        </div>
                        {start && (
                          <p className="flex items-center gap-1.5 text-sm text-ink">
                            <CalendarDays size={14} className="text-muted" aria-hidden />
                            {start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        )}
                        <p className="flex items-center gap-1.5 text-sm text-muted">
                          <MapPin size={14} aria-hidden /> {[theatre.name, screen?.name].filter(Boolean).join(' · ') || 'Cinema'}
                        </p>
                        <dl className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-2 text-sm">
                          <div><dt className="text-xs text-muted">Seats</dt><dd className="font-medium text-ink">{(booking.seats ?? []).map(seatLabel).join(', ')}</dd></div>
                          {typeof booking.totalPrice === 'number' && (
                            <div><dt className="text-xs text-muted">Amount</dt><dd className="font-medium tabular-nums text-ink">₹{booking.totalPrice}</dd></div>
                          )}
                        </dl>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 border-t border-dashed border-line pt-4 sm:flex-col sm:justify-center sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                      <Link to={ticketUrl} className="rounded-ui bg-white p-2" aria-label="View ticket">
                        <QRCodeCanvas value={`${window.location.origin}${ticketUrl}`} size={88} level="L" includeMargin={false} />
                      </Link>
                      <div className="flex flex-1 flex-col gap-2 sm:flex-none">
                        <Link to={ticketUrl} className={buttonClass('secondary', 'sm')}>View ticket</Link>
                        <Button variant="ghost" size="sm" loading={downloadingId === booking._id} disabled={downloadingId !== null} onClick={() => handleDownload(booking._id, title)}>
                          <Download size={14} aria-hidden /> Download
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </QueryState>
      )}
    </>
  );
};
