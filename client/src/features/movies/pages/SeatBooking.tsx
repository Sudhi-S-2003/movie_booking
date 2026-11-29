import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { EmptyState, Button, IconButton, Skeleton } from '../../../components/ui/index.js';
import { MAX_SEATS, useSeatBooking } from '../../../hooks/useSeatBooking.js';
import { BookingHeader, SeatCountPicker, SeatMap, SeatLegend, BookingBottomBar } from '../components/booking/index.js';
import { cn } from '../../../utils/cn.js';

/**
 * Seat selection as a focused, full-screen mode: compact top bar, the map
 * filling the screen, and the pay bar at the bottom. Covers the site chrome
 * (like a checkout step) and locks page scroll while open.
 */
export const SeatBooking = () => {
  const b = useSeatBooking();
  const [showLegend, setShowLegend] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const shell = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-[60] flex flex-col bg-background text-ink" style={{ paddingTop: 'env(safe-area-inset-top)' }}>{children}</div>
  );

  if (b.loadError) {
    return shell(
      <div className="m-auto max-w-md px-4">
        <EmptyState title="This show isn't available" description="It may have ended or been removed." action={<Button onClick={() => b.navigate('/movies')}>Browse movies</Button>} />
      </div>,
    );
  }

  if (!b.showtime) {
    return shell(
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-6" role="status" aria-label="Loading seats">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-10" />
        <Skeleton className="flex-1" />
      </div>,
    );
  }

  const st = b.showtime as unknown as { movieId: { title?: string } | string; screenId: unknown; theatreId: unknown; startTime: string; format?: string };
  const title = typeof st.movieId === 'object' ? st.movieId.title : undefined;

  return shell(
    <>
      <SEO title={title ? `Select seats · ${title}` : 'Select seats'} description="Choose your seats." />

      {/* Top bar */}
      <header className="shrink-0 border-b border-line bg-surface">
        <div className="flex items-center gap-3 px-3 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <BookingHeader movie={st.movieId} theatre={st.theatreId} screen={st.screenId} showtime={st} onBack={() => b.navigate(-1)} />
          </div>
          <IconButton label={showLegend ? 'Hide seat guide' : 'Show seat guide'} variant="secondary" aria-expanded={showLegend} onClick={() => setShowLegend((s) => !s)} className="lg:hidden">
            <Info size={16} />
          </IconButton>
        </div>
        <div className="flex flex-col gap-3 border-t border-line px-3 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <SeatCountPicker seatCount={b.seatCount} max={MAX_SEATS} onCountChange={b.handleSeatCountChange} />
          <div className={cn('lg:block', showLegend ? 'block' : 'hidden')}><SeatLegend sections={b.sections} /></div>
        </div>
      </header>

      {/* Map */}
      <main className="relative min-h-0 flex-1 bg-background">
        {b.sections.length === 0 ? (
          <div className="flex h-full items-center justify-center p-4"><EmptyState title="Seat layout unavailable" description="This screen has no seats configured yet." /></div>
        ) : (
          <SeatMap sections={b.sections} selectedIds={b.selectedIds} lockedSeats={b.lockedSeats} prices={b.prices} onSeatClick={b.handleSeatClick} />
        )}
        <p className="pointer-events-none absolute left-4 top-3 hidden items-center gap-1 rounded-full bg-surface/90 px-2.5 py-1 text-xs text-muted shadow-sm sm:flex">
          Drag to move · Ctrl + scroll to zoom
        </p>
      </main>

      <BookingBottomBar
        selectedSeats={b.selectedSeats}
        seatCount={b.seatCount}
        totalPrice={b.totalPrice}
        timeLeft={b.timeLeft}
        formatTime={b.formatTime}
        onClear={b.handleClear}
        onProceed={b.proceedToCheckout}
      />
    </>,
  );
};
