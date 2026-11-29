import { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useBookingStore } from '../store/bookingStore.js';
import { useAuthStore } from '../store/authStore.js';
import { useSeatTracking } from './useSeatTracking.js';
import { useBookingSession } from '../providers/BookingSessionProvider.js';
import { bookingSocket } from '../services/socket/index.js';
import { bookingsApi } from '../services/api/index.js';
import { SeatStatus } from '../constants/enums.js';
import { toast } from '../utils/toast.js';
import {
  blockOf, findBestRun, findBlock, leavesSingleGap, seatTiers, tierPrices, tierSections as buildSections,
  type LayoutRow, type PricingOverride,
} from '../features/movies/components/booking/seatEngine.js';

export const MAX_SEATS = 10;
const HOLD_SECONDS = 600;

/**
 * Seat selection for one showtime.
 *  - Live seat state over the booking socket (others' holds and bookings).
 *  - Pick a party size to select a whole block in one tap (centred on the
 *    tapped seat, never across an aisle), or pick seats one by one.
 *  - Never strands a single empty seat next to a selection.
 *  - Seats are held on the server; a failed hold is rolled back and explained.
 *  - Prices follow the showtime's own pricing (same rules as the server).
 */
export const useSeatBooking = () => {
  const { showtimeId } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthStore();
  const { selectedSeats, toggleSeat, clearSelection, addReservationId, setShowtime: setGlobalShowtime } = useBookingStore();
  const { lockedSeats } = useSeatTracking();
  const { showtime, setShowtime: setProviderShowtime } = useBookingSession();

  const [timeLeft, setTimeLeft] = useState(HOLD_SECONDS);
  const [seatCount, setSeatCount] = useState<number | null>(2);
  const [loadError, setLoadError] = useState(false);

  // ── Live seat state ───────────────────────────────────────────────────
  useEffect(() => {
    if (!showtimeId) return;
    setGlobalShowtime(showtimeId);
    // After a reconnect, events may have been missed: re-read seat state.
    const resync = () => {
      bookingsApi.getShowtimeDetails(showtimeId)
        .then((res) => bookingSocket.initializeSeats(res.reservations || []))
        .catch(() => undefined);
    };
    const release = bookingSocket.watchShowtime(showtimeId, resync);
    if (!showtime) {
      bookingsApi.getShowtimeDetails(showtimeId)
        .then((res) => {
          setProviderShowtime(res.showtime);
          bookingSocket.initializeSeats(res.reservations || []);
        })
        .catch(() => setLoadError(true));
    }
    return release;
  }, [showtimeId, setGlobalShowtime, showtime, setProviderShowtime]);

  // ── Hold timer: selected seats are released when it runs out ───────────
  useEffect(() => {
    if (selectedSeats.length === 0) { setTimeLeft(HOLD_SECONDS); return; }
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearSelection();
          toast.info('Your seat hold expired. Please choose your seats again.');
          return HOLD_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedSeats.length, clearSelection]);

  // ── Derived data ──────────────────────────────────────────────────────
  const screen = showtime?.screenId as { layout?: LayoutRow[] } | undefined;
  const layout = screen?.layout;
  const prices = useMemo(() => tierPrices((showtime as { pricingOverrides?: PricingOverride[] } | null)?.pricingOverrides), [showtime]);
  const tiers = useMemo(() => seatTiers(layout), [layout]);
  const sections = useMemo(() => buildSections(layout, prices), [layout, prices]);
  const priceOf = useCallback((id: string) => prices[tiers.get(id) ?? 'standard'] ?? prices.standard ?? 0, [prices, tiers]);
  const totalPrice = useMemo(() => selectedSeats.reduce((sum, s) => sum + s.price, 0), [selectedSeats]);
  const selectedIds = useMemo(() => new Set(selectedSeats.map((s) => s.id)), [selectedSeats]);

  const isFree = useCallback((id: string) => {
    const status = lockedSeats[id];
    if (status === SeatStatus.BOOKED) return false;
    if (status === SeatStatus.LOCKED && !selectedIds.has(id)) return false;
    return tiers.has(id);
  }, [lockedSeats, selectedIds, tiers]);

  // ── Server holds ──────────────────────────────────────────────────────
  const release = useCallback(async (ids: string[]) => {
    if (!showtimeId || ids.length === 0) return;
    if (isAuthenticated) await bookingsApi.unlockSeats(showtimeId, ids).catch(() => undefined);
  }, [showtimeId, isAuthenticated]);

  /** Select seats optimistically, then hold them on the server; roll back on failure. */
  const hold = useCallback(async (ids: string[]) => {
    if (!showtimeId || ids.length === 0) return;
    ids.forEach((id) => toggleSeat(id, priceOf(id)));
    if (!isAuthenticated) return; // held for real after sign-in at checkout
    try {
      const res = await bookingsApi.lockSeats(showtimeId, ids, ids.map(priceOf));
      res.reservations.forEach((r: { _id: string; seatId?: string }, i: number) => addReservationId(r._id, r.seatId ?? ids[i]!));
    } catch {
      const still = new Set(useBookingStore.getState().selectedSeats.map((s) => s.id));
      ids.forEach((id) => { if (still.has(id)) toggleSeat(id, priceOf(id)); });
      toast.error(ids.length > 1 ? 'Some of those seats were just taken. Please pick again.' : `Seat ${ids[0]} was just taken. Please pick another.`);
    }
  }, [showtimeId, isAuthenticated, toggleSeat, priceOf, addReservationId]);

  const handleClear = useCallback(async () => {
    const ids = useBookingStore.getState().selectedSeats.map((s) => s.id);
    clearSelection();
    await release(ids);
  }, [clearSelection, release]);

  // ── Seat taps ─────────────────────────────────────────────────────────
  const handleSeatClick = useCallback(async (seatId: string) => {
    if (!showtimeId) return;
    const current = useBookingStore.getState().selectedSeats.map((s) => s.id);

    // Tapping a selected seat: in party mode start over, otherwise drop that seat.
    if (selectedIds.has(seatId)) {
      if (seatCount) { await handleClear(); return; }
      toggleSeat(seatId, priceOf(seatId));
      await release([seatId]);
      return;
    }
    if (!isFree(seatId)) return;

    if (seatCount) {
      // Party partly picked → this tap adds the rest; complete party → start over.
      const adding = current.length > 0 && current.length < seatCount;
      const need = adding ? seatCount - current.length : seatCount;
      const free = (id: string) => isFree(id) && !selectedIds.has(id);
      let pick = findBlock(layout, seatId, need, free) ?? findBestRun(layout, seatId, need, free);
      if (pick.length === 0) return;
      if (!adding && current.length) {
        current.forEach((id) => toggleSeat(id, priceOf(id)));
        await release(current);
      }
      pick = pick.slice(0, need);
      await hold(pick);
      const total = (adding ? current.length : 0) + pick.length;
      if (total < seatCount) {
        const left = seatCount - total;
        toast.info(`${total} of ${seatCount} seats picked here. Tap another seat to add the remaining ${left}.`);
      }
      return;
    }

    if (current.length >= MAX_SEATS) {
      toast.info(`You can book up to ${MAX_SEATS} seats at a time.`);
      return;
    }
    const taken = new Set([...current, seatId]);
    if (leavesSingleGap(blockOf(layout, seatId), isFree, taken)) {
      toast.info("Please don't leave a single empty seat between seats. Pick the seat next to it instead.");
      return;
    }
    await hold([seatId]);
  }, [showtimeId, selectedIds, seatCount, isFree, layout, priceOf, toggleSeat, release, hold, handleClear]);

  const handleSeatCountChange = useCallback((n: number | null) => {
    setSeatCount(n);
    if (n !== null && selectedSeats.length > 0 && selectedSeats.length !== n) void handleClear();
  }, [selectedSeats.length, handleClear]);

  const proceedToCheckout = useCallback(() => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: `/booking/${showtimeId}` } });
      return;
    }
    navigate('/checkout');
  }, [isAuthenticated, navigate, showtimeId]);

  const formatTime = useCallback((s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, []);

  return {
    showtimeId, showtime, loadError, layout, sections, prices, tiers,
    selectedSeats, selectedIds, lockedSeats, isFree,
    seatCount, timeLeft, totalPrice, formatTime,
    handleSeatClick, handleSeatCountChange, handleClear, proceedToCheckout, navigate,
  };
};
