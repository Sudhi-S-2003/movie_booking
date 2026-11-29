import { memo } from 'react';
import { cn } from '../../../../utils/cn.js';
import { getTierColor, isWideTier, TIER_LABELS } from './constants.js';

export type SeatState = 'available' | 'selected' | 'sold' | 'held';

interface SeatButtonProps {
  seatId: string;
  label: string;
  tier: string;
  price: number;
  state: SeatState;
  onClick: (id: string) => void;
}

/** One seat. Size comes from the parent's --seat CSS variable so the map can scale. */
export const SeatButton = memo(({ seatId, label, tier, price, state, onClick }: SeatButtonProps) => {
  const c = getTierColor(tier);
  const disabled = state === 'sold' || state === 'held';
  const status = state === 'sold' ? 'sold' : state === 'held' ? 'being booked by someone else' : state === 'selected' ? 'selected' : 'available';
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onClick(seatId)}
      aria-pressed={state === 'selected'}
      aria-label={`Seat ${seatId}, ${TIER_LABELS[tier] ?? tier}, ₹${price}, ${status}`}
      title={`${seatId} · ${TIER_LABELS[tier] ?? tier} · ₹${price}`}
      style={{ width: isWideTier(tier) ? 'calc(var(--seat) * 1.35)' : 'var(--seat)', height: 'var(--seat)' }}
      className={cn(
        'relative flex shrink-0 select-none items-center justify-center rounded-t-[7px] rounded-b-[4px] border text-[11px] font-medium tabular-nums transition-colors',
        state === 'available' && [c.ring, c.text, c.hover, 'bg-transparent'],
        state === 'selected' && 'border-primary bg-primary text-primary-fg',
        state === 'sold' && 'cursor-not-allowed border-transparent bg-ink/[0.08] text-transparent',
        state === 'held' && 'cursor-not-allowed border-dashed border-amber-400/50 text-amber-400/50',
      )}
    >
      {state === 'sold' ? '' : label}
    </button>
  );
});
SeatButton.displayName = 'SeatButton';
