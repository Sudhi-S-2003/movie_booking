import { useSyncExternalStore } from 'react';
import { bookingSocket } from '../services/socket/index.js';

/** Live seat statuses for the watched showtime (server-driven, read-only). */
export const useSeatTracking = () => {
  const lockedSeats = useSyncExternalStore(bookingSocket.subscribe, bookingSocket.getSnapshot);
  return { lockedSeats };
};
