import type { Namespace } from 'socket.io';
import { presenceService } from '../presence.service.js';

/**
 * Presence channel — signed-in users only. Connection counting (multi-tab /
 * multi-node safe) lives in presenceService; this only wires lifecycle.
 */
const HEARTBEAT_MS = 5 * 60 * 1000; // service throttles DB writes to 15 min

export const registerPresenceHandlers = (ns: Namespace) => {
  ns.on('connection', (socket) => {
    const userId = socket.data.userId as string | null;
    const sessionId = socket.data.sessionId as string | null;
    if (!userId) return;

    presenceService.handleConnection(userId, sessionId).catch((e) => console.error('[presence] connect:', e));
    const heartbeat = setInterval(() => {
      presenceService.updateHeartbeat(sessionId).catch((e) => console.error('[presence] heartbeat:', e));
    }, HEARTBEAT_MS);

    socket.on('disconnect', () => {
      clearInterval(heartbeat);
      presenceService.handleDisconnect(userId, sessionId).catch((e) => console.error('[presence] disconnect:', e));
    });
  });
};
