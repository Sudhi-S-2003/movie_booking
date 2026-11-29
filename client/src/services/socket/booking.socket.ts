import { EmitterSocket } from './emitter-socket.js';
import { NS, type SeatEvent } from './events.js';

/**
 * Booking — read-only live seat map. Seat state changes ONLY through REST
 * (lock / unlock / pay / counter sale); the server then broadcasts to the
 * showtime room. There is no client-side lock/release emit any more (the old
 * relay let any client paint seats as locked for everyone).
 *
 * Exposes a `useSyncExternalStore`-compatible snapshot of seat statuses.
 */
class BookingSocketService extends EmitterSocket {
  private storeListeners = new Set<() => void>();
  private snapshot: Record<string, string> = {};
  private resync = new Set<() => void>();

  constructor() {
    super(NS.booking, 'public');
    this.on('seat_locked', ({ seatId, status }: SeatEvent) => this.set(seatId, status ?? 'locked'));
    this.on('seat_booked', ({ seatId, status }: SeatEvent) => this.set(seatId, status ?? 'booked'));
    this.on('seat_released', ({ seatId }: SeatEvent) => this.set(seatId, null));
    // Events missed while offline: ask watchers to re-initialise from REST.
    this.onReconnect(() => this.resync.forEach((cb) => cb()));
  }

  private set(seatId: string, status: string | null) {
    if (status === null) {
      const { [seatId]: _drop, ...rest } = this.snapshot;
      this.snapshot = rest;
    } else {
      this.snapshot = { ...this.snapshot, [seatId]: status };
    }
    this.notify();
  }

  /** Watch a showtime (connects; ref-counted room). Returns release. */
  watchShowtime(showtimeId: string, onResync?: () => void): () => void {
    this.connect();
    if (onResync) this.resync.add(onResync);
    const release = this.acquireRoom(
      `showtime:${showtimeId}`,
      () => { this.socket.emit('join_showtime', showtimeId); },
      () => { this.socket.emit('leave_showtime', showtimeId); },
    );
    return () => {
      release();
      if (onResync) this.resync.delete(onResync);
      this.disconnect();
    };
  }

  initializeSeats(reservations: { seatId: string; status: string }[]) {
    const next: Record<string, string> = {};
    reservations.forEach((r) => { next[r.seatId] = r.status; });
    this.snapshot = next;
    this.notify();
  }

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.storeListeners.add(listener);
    return () => { this.storeListeners.delete(listener); };
  };

  private notify() {
    this.storeListeners.forEach((l) => l());
  }
}

export const bookingSocket = new BookingSocketService();
