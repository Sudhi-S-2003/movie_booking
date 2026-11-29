import { memo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Timer, X } from 'lucide-react';
import { Button } from '../../../../components/ui/index.js';
import { cn } from '../../../../utils/cn.js';
import { formatINR } from './constants.js';

interface BookingBottomBarProps {
  selectedSeats: { id: string; price: number }[];
  seatCount: number | null;
  totalPrice: number;
  timeLeft: number;
  formatTime: (s: number) => string;
  onClear: () => void;
  onProceed: () => void;
}

/** Sticky summary: selected seats, hold timer, total and the pay button. */
export const BookingBottomBar = memo(({ selectedSeats, seatCount, totalPrice, timeLeft, formatTime, onClear, onProceed }: BookingBottomBarProps) => {
  const count = selectedSeats.length;
  const missing = seatCount !== null && count > 0 && count < seatCount ? seatCount - count : 0;
  return (
    <div className="shrink-0 border-t border-line bg-surface" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <AnimatePresence mode="wait" initial={false}>
          {count === 0 ? (
            <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex-1 text-sm text-muted">
              {seatCount ? `Tap any seat to pick ${seatCount} seats together.` : 'Tap seats to pick them one by one.'}
            </motion.p>
          ) : (
            <motion.div key="sum" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex min-w-0 flex-1 items-center gap-4">
              <div className="min-w-0">
                <p className="text-lg font-semibold tabular-nums text-ink">{formatINR(totalPrice)}</p>
                <p className="truncate text-xs text-muted">{count} {count === 1 ? 'seat' : 'seats'} · {selectedSeats.map((s) => s.id).join(', ')}</p>
              </div>
              <span
                className={cn('hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs tabular-nums sm:flex', timeLeft <= 60 ? 'bg-rose-500/12 text-rose-400' : 'bg-ink/[0.06] text-muted')}
                title="Your seats are held until the timer ends"
              >
                <Timer className="h-3.5 w-3.5" aria-hidden /> {formatTime(timeLeft)}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
        {count > 0 && <Button variant="ghost" onClick={onClear}><X className="h-4 w-4" aria-hidden />Clear</Button>}
        <Button size="lg" disabled={count === 0 || missing > 0} onClick={onProceed} className="min-w-[10rem]">
          {missing > 0 ? `Pick ${missing} more` : count ? `Pay ${formatINR(totalPrice)}` : 'Pay'}
        </Button>
      </div>
    </div>
  );
});
BookingBottomBar.displayName = 'BookingBottomBar';
