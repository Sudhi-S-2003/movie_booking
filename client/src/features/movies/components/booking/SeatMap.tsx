import { memo } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { IconButton } from '../../../../components/ui/index.js';
import { SeatButton, type SeatState } from './SeatButton.js';
import { formatINR, getTierColor, normalizeTier, TIER_LABELS } from './constants.js';
import { seatIdOf, type TierSection } from './seatEngine.js';
import { usePanZoom } from './usePanZoom.js';
import { SeatStatus } from '../../../../constants/enums.js';

interface SeatMapProps {
  sections: TierSection[];
  selectedIds: Set<string>;
  lockedSeats: Record<string, string>;
  prices: Record<string, number>;
  onSeatClick: (seatId: string) => void;
}

const GAP = 6;     // between seats
const AISLE = 18;  // column "space"
const LABEL = 26;  // row letter column

/**
 * Full-bleed auditorium map. Fills its parent; pan by dragging, zoom with
 * pinch, Ctrl/⌘ + wheel or the buttons. Starts fitted to the screen.
 */
export const SeatMap = memo(({ sections, selectedIds, lockedSeats, prices, onSeatClick }: SeatMapProps) => {
  const pz = usePanZoom([sections]);

  const stateOf = (id: string): SeatState => {
    if (selectedIds.has(id)) return 'selected';
    const s = lockedSeats[id];
    if (s === SeatStatus.BOOKED) return 'sold';
    if (s === SeatStatus.LOCKED) return 'held';
    return 'available';
  };

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden">
      <div
        ref={pz.viewport}
        {...pz.handlers}
        className="h-full w-full cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing"
        role="application"
        aria-label="Seat map. Drag to move, pinch or use the zoom buttons to zoom."
      >
        <div ref={pz.canvas} style={{ ...pz.style, ['--seat' as string]: '30px' }} className="inline-flex flex-col items-center px-6 pb-10">
          {/* Screen */}
          <div className="mb-10 flex w-full flex-col items-center px-8 pt-2">
            <svg viewBox="0 0 400 40" preserveAspectRatio="none" className="h-8 w-full max-w-[560px]" aria-hidden>
              <defs>
                <linearGradient id="screen-glow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--color-primary)" stopOpacity="0.3" />
                  <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M4 30 Q200 -6 396 30 L396 40 Q200 4 4 40 Z" fill="url(#screen-glow)" />
              <path d="M4 30 Q200 -6 396 30" fill="none" stroke="var(--color-primary)" strokeWidth="3" strokeLinecap="round" />
            </svg>
            <p className="mt-1 text-xs text-muted">Screen this way</p>
          </div>

          {sections.map((section, sIdx) => {
            const c = getTierColor(section.tier);
            return (
              <section key={`${section.tier}-${sIdx}`} className="mb-8 w-full last:mb-0" aria-label={`${TIER_LABELS[section.tier] ?? section.tier} seats`}>
                <div className="mb-3 flex items-center justify-center gap-3">
                  <span className="h-px max-w-[40%] flex-1 bg-line" aria-hidden />
                  <span className={`h-2 w-2 rounded-full ${c.dot}`} aria-hidden />
                  <span className="text-sm font-medium text-ink">{TIER_LABELS[section.tier] ?? section.tier}</span>
                  <span className="text-sm text-muted">{formatINR(section.price)}</span>
                  <span className="h-px max-w-[40%] flex-1 bg-line" aria-hidden />
                </div>
                <div className="flex flex-col items-center" style={{ gap: GAP + 2 }}>
                  {section.rows.map((row) => (
                    <div key={row.name} className="flex items-center" style={{ gap: GAP }}>
                      <span className="text-center text-xs text-muted" style={{ width: LABEL }}>{row.name}</span>
                      {(row.columns ?? []).map((col, i) => {
                        if (col.type !== 'seat' || !col.name) return <span key={`a-${i}`} style={{ width: AISLE }} aria-hidden />;
                        const id = seatIdOf(row.name!, col.name);
                        const tier = normalizeTier(col.priceGroup ?? '');
                        return <SeatButton key={id} seatId={id} label={col.name} tier={tier} price={prices[tier] ?? section.price} state={stateOf(id)} onClick={onSeatClick} />;
                      })}
                      <span className="text-center text-xs text-muted" style={{ width: LABEL }}>{row.name}</span>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* Zoom controls */}
      <div className="absolute bottom-4 right-4 flex flex-col overflow-hidden rounded-ui border border-line bg-surface/95 shadow-lg backdrop-blur">
        <IconButton label="Zoom in" disabled={!pz.canZoomIn} onClick={pz.zoomIn} className="rounded-none"><Plus size={16} /></IconButton>
        <IconButton label="Fit to screen" disabled={pz.isFitted} onClick={pz.fit} className="rounded-none border-y border-line"><Maximize2 size={14} /></IconButton>
        <IconButton label="Zoom out" disabled={!pz.canZoomOut} onClick={pz.zoomOut} className="rounded-none"><Minus size={16} /></IconButton>
      </div>
    </div>
  );
});
SeatMap.displayName = 'SeatMap';
