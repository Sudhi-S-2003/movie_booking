import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { QRCodeCanvas } from 'qrcode.react';
import { toPng } from 'html-to-image';
import { Calendar, Clock, MapPin, Download, AlertCircle } from 'lucide-react';
import { bookingsApi } from '../../../services/api/bookings.api.js';
import { Badge, Button, EmptyState, Spinner } from '../../../components/ui/index.js';
import { toast } from '../../../utils/toast.js';
import { SITE_CONFIG } from '../../../config/site.config.js';

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

const PublicTicket = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const sig = searchParams.get('sig');

  const [booking, setBooking] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ticketRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!id || !sig) { setError('This ticket link is incomplete.'); setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const response = await bookingsApi.getPublicTicket(id, sig);
      if (response?.booking) {
        const r = response as unknown as { seats?: string[]; total?: number };
        // One ticket covers the whole purchase (all seats bought together).
        setBooking({ ...response.booking, seats: r.seats?.length ? r.seats : [response.booking.seatId], total: r.total ?? response.booking.price });
      }
      else setError('Invalid or expired ticket link.');
    } catch {
      setError('Failed to load ticket details.');
    } finally {
      setLoading(false);
    }
  }, [id, sig]);

  useEffect(() => { void load(); }, [load]);

  const handleDownload = async () => {
    if (!ticketRef.current) return;
    setSaving(true);
    try {
      const dataUrl = await toPng(ticketRef.current, { cacheBust: true, backgroundColor: '#0f172a', style: { borderRadius: '0' } });
      const link = document.createElement('a');
      link.download = `Ticket-${(booking?.seats ?? [booking?.seatId ?? id]).join("_")}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      toast.error('Could not save the ticket image.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center bg-background"><Spinner label="Checking your ticket…" /></div>;
  }

  if (error || !booking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <EmptyState className="w-full max-w-sm rounded-card border border-line bg-surface"
          icon={<AlertCircle className="h-5 w-5 text-rose-400" aria-hidden />}
          title="We couldn’t verify this ticket"
          description={error ?? 'This ticket could not be verified.'}
          action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />
      </div>
    );
  }

  const showtime = obj(booking.showtimeId);
  const movie = obj(showtime.movieId);
  const theatre = obj(showtime.theatreId);
  const screen = obj(showtime.screenId);
  const start = showtime.startTime ? new Date(showtime.startTime) : null;
  const isPast = start ? start.getTime() < Date.now() : false;

  return (
    <div className="flex min-h-screen flex-col items-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{SITE_CONFIG.name}</p>
            <h1 className="text-xl font-semibold text-ink">Your ticket</h1>
          </div>
          <Button size="sm" loading={saving} onClick={handleDownload}>{!saving && <Download size={16} aria-hidden />} {saving ? 'Saving…' : 'Save image'}</Button>
        </div>

        <div ref={ticketRef} className="overflow-hidden rounded-card border border-line bg-surface">
          <div className="flex gap-4 p-5">
            <div className="aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-ui border border-line bg-surface-2">
              {movie.posterUrl && <img src={movie.posterUrl} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="min-w-0 space-y-2">
              <h2 className="break-words text-lg font-semibold leading-tight text-ink">{movie.title ?? 'Movie'}</h2>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {movie.certification && <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink">{movie.certification}</span>}
                {movie.duration ? <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink">{movie.duration} min</span> : null}
                {showtime.format && <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink">{showtime.format}</span>}
              </div>
              <Badge value={isPast ? 'closed' : 'active'} label={isPast ? 'Show ended' : 'Valid'} />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-4 border-t border-dashed border-line p-5 text-sm">
            <div className="col-span-2 flex gap-2">
              <MapPin size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <div><dt className="text-xs text-muted">Cinema</dt><dd className="font-medium text-ink">{theatre.name ?? '—'}</dd>{screen.name && <dd className="text-xs text-muted">{screen.name}</dd>}</div>
            </div>
            <div className="flex gap-2">
              <Calendar size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <div><dt className="text-xs text-muted">Date</dt><dd className="font-medium text-ink">{start ? start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</dd></div>
            </div>
            <div className="flex gap-2">
              <Clock size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <div><dt className="text-xs text-muted">Showtime</dt><dd className="font-medium text-ink">{start ? start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</dd></div>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-xs text-muted">{booking.seats.length === 1 ? 'Seat' : `${booking.seats.length} seats`}</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {booking.seats.map((s: string) => <span key={s} className="rounded-ui bg-primary/12 px-2 py-0.5 text-base font-semibold text-ink">{s}</span>)}
              </dd>
            </div>
            <div className="col-span-2 text-left sm:col-span-1 sm:text-right">
              <dt className="text-xs text-muted">Total paid</dt>
              <dd className="text-xl font-semibold tabular-nums text-ink">{typeof booking.total === 'number' ? `₹${booking.total.toLocaleString('en-IN')}` : '—'}</dd>
            </div>
          </dl>

          <div className="flex flex-col items-center gap-2 border-t border-dashed border-line p-5">
            <div className="rounded-ui bg-white p-3">
              <QRCodeCanvas value={`${window.location.origin}/ticket/${id}?sig=${sig}`} size={176} level="H" includeMargin={false} />
            </div>
            <p className="text-xs text-muted">Scan at the entrance · single entry · non-transferable</p>
          </div>
        </div>

        <p className="break-all text-center font-mono text-xs text-muted">Booking ID {id}</p>
      </div>
    </div>
  );
};

export default PublicTicket;
