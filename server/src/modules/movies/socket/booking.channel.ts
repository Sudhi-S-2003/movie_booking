import type { Namespace } from 'socket.io';
import { Showtime } from '../models/showtime.model.js';
import { onEvent, objectId, allow, deny, LIMITS } from '../../../socket/guards.js';
import { rooms } from '../../../socket/events.js';

/**
 * Booking channel — read-only live seat map per showtime.
 *
 * Public: anyone viewing a showtime may watch it (handshake attaches the user
 * when a token is sent). Rooms: `showtime:<id>`, joined only for showtimes
 * that exist.
 *
 * Seat state is emitted ONLY by the server after a successful REST lock /
 * release / booking (see emitSeatEvent). The old client-emitted
 * `lock_seat` / `release_seat` relay let any client paint arbitrary seats as
 * locked for everyone and is intentionally gone — those events are ignored.
 */
const MAX_SHOWTIME_ROOMS = 5;

export const registerBookingHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const joined = new Set<string>();

    onEvent(socket, 'join_showtime', objectId, async (showtimeId, ack) => {
      if (joined.has(showtimeId)) return allow(ack);
      if (joined.size >= MAX_SHOWTIME_ROOMS) return deny(ack, 'RATE_LIMITED');
      if (!(await Showtime.exists({ _id: showtimeId }))) return deny(ack, 'NOT_FOUND');
      if (!socket.connected) return;
      joined.add(showtimeId);
      await socket.join(rooms.showtime(showtimeId));
      allow(ack);
    }, LIMITS.join);

    onEvent(socket, 'leave_showtime', objectId, async (showtimeId) => {
      joined.delete(showtimeId);
      await socket.leave(rooms.showtime(showtimeId));
    }, LIMITS.join);
  });
};
