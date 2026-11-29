import { Link, useLocation, Navigate } from 'react-router-dom';
import { CheckCircle2, Printer, Home } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { Badge, Button, buttonClass } from '../../../components/ui/index.js';

interface SuccessState {
  movie?: string;
  theatre?: string;
  seats?: unknown[];
  total?: number;
  transactionId?: string;
}

export const Success = () => {
  const location = useLocation();
  const data = location.state as SuccessState | null;

  if (!data) return <Navigate to="/" replace />;

  const { movie, theatre, seats = [], total, transactionId } = data;

  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-10">
      <SEO title="Booking Confirmed" description="Your booking has been successfully confirmed." />
      <div className="w-full max-w-md">
        <div className="overflow-hidden rounded-card border border-line bg-surface">
          <div className="flex flex-col items-center gap-2 border-b border-line px-6 py-8 text-center">
            <CheckCircle2 size={40} className="text-emerald-500" aria-hidden />
            <h1 className="text-xl font-semibold text-ink">Booking confirmed</h1>
            <p className="text-sm text-muted">Your tickets are in My tickets with a QR code for entry.</p>
            {transactionId && <p className="text-xs text-muted">Transaction <span className="font-mono text-ink">{transactionId}</span></p>}
          </div>

          <dl className="space-y-4 p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <dt className="text-xs text-muted">Movie</dt>
                <dd className="text-lg font-semibold leading-tight text-ink">{movie ?? '—'}</dd>
              </div>
              <Badge value="paid" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div><dt className="text-xs text-muted">Cinema</dt><dd className="text-sm font-medium text-ink">{theatre ?? '—'}</dd></div>
              <div><dt className="text-xs text-muted">Seats</dt><dd className="text-sm font-medium text-ink">{seats.map(String).join(', ') || '—'}</dd></div>
            </div>
            <div className="flex items-end justify-between border-t border-dashed border-line pt-4">
              <Button variant="ghost" size="sm" onClick={() => window.print()}><Printer size={14} aria-hidden /> Print</Button>
              {typeof total === 'number' && (
                <div className="text-right">
                  <dt className="text-xs text-muted">Total paid</dt>
                  <dd className="text-xl font-semibold tabular-nums text-ink">₹{total}</dd>
                </div>
              )}
            </div>
          </dl>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Link to="/user/bookings" className={`${buttonClass('primary')} flex-1`}>View my tickets</Link>
          <Link to="/" className={`${buttonClass('secondary')} flex-1`}><Home size={16} aria-hidden /> Back to home</Link>
        </div>
      </div>
    </div>
  );
};
