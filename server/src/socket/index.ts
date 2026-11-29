import { Server, type Namespace } from 'socket.io';
import type { Server as HttpServer } from 'http';
import { env } from '../env.js';
import { allowedOrigins } from '../config/cors.js';
import { registerBookingHandlers } from '../modules/movies/socket/booking.channel.js';
import { registerSupportMessagesHandlers } from '../modules/support/socket/supportMessages.channel.js';
import { registerSupportListHandlers } from '../modules/support/socket/supportList.channel.js';
import { registerHashtagHandlers } from '../modules/social/socket/hashtag.channel.js';
import { registerChatMessagesHandlers } from '../modules/chat/socket/chatMessages.channel.js';
import { registerChatListHandlers } from '../modules/chat/socket/chatList.channel.js';
import { registerNotificationHandlers } from '../modules/notifications/socket/notificationPush.channel.js';
import { registerPresenceHandlers } from '../modules/notifications/socket/presence.channel.js';
import { authenticateHandshake } from './socketAuth.middleware.js';
import { installSocketBudget } from './guards.js';
import { globalSocketRateLimiter } from '../middleware/rateLimit.middleware.js';
import { NS, NS_ACCESS, rooms, type NamespaceName, type SeatEvent } from './events.js';

export { NS, rooms } from './events.js';

/**
 * Socket.io bootstrap. One server, one namespace per feature (see events.ts).
 *
 * Every namespace gets, in order:
 *   1. per-IP connection rate limit,
 *   2. handshake auth (JWT + live session + portal rule, or scoped guest token),
 *   3. per-socket packet budget, `user:<id>` and `session:<id>` rooms
 *      (the session room is how logout / revoke / suspend kick live sockets),
 *   4. the feature's own handlers.
 *
 * All accessors below are best-effort: before init (tests, worker process) they
 * return an inert namespace whose emits are no-ops, so business code that
 * already committed a DB write can never fail because sockets are absent.
 */

let io: Server | null = null;
const namespaces = new Map<NamespaceName, Namespace>();

const REGISTER: Record<NamespaceName, (ns: Namespace) => void> = {
  [NS.booking]:         registerBookingHandlers,
  [NS.supportMessages]: registerSupportMessagesHandlers,
  [NS.supportList]:     registerSupportListHandlers,
  [NS.hashtag]:         registerHashtagHandlers,
  [NS.chatMessages]:    registerChatMessagesHandlers,
  [NS.chatList]:        registerChatListHandlers,
  [NS.notifications]:   registerNotificationHandlers,
  [NS.presence]:        registerPresenceHandlers,
};

/** Attach the Redis adapter when REDIS_URL answers; otherwise stay single-node. */
const attachRedisAdapter = async (server: Server) => {
  if (env.NODE_ENV === 'test' || process.env.SOCKET_REDIS === 'off') return;
  try {
    const [{ createAdapter }, IORedisMod] = await Promise.all([
      import('@socket.io/redis-adapter'),
      import('ioredis'),
    ]);
    const IORedis = ((IORedisMod as any).default ?? IORedisMod) as typeof import('ioredis').default;
    const opts = { lazyConnect: true, maxRetriesPerRequest: 2, enableOfflineQueue: false, connectTimeout: 3000 };
    const pub = new IORedis(env.REDIS_URL, opts);
    const sub = pub.duplicate();
    // Errors are reported once below; per-retry events would flood the log.
    const ignore = () => {};
    pub.on('error', ignore);
    sub.on('error', ignore);
    try {
      await Promise.all([pub.connect(), sub.connect()]);
    } catch (err) {
      // Stop both clients so they don't keep retrying in the background.
      pub.disconnect();
      sub.disconnect();
      throw err;
    }
    server.adapter(createAdapter(pub, sub));
    console.log('🔁 Socket.io Redis adapter enabled');
  } catch (err) {
    const e = err as Error & { code?: string };
    console.warn(`⚠️ Socket.io Redis adapter unavailable (${e.message || e.code || e.name}), running single-node. Set SOCKET_REDIS=off to skip this check.`);
  }
};

export const initSocket = (server: HttpServer) => {
  io = new Server(server, {
    cors: { origin: allowedOrigins, methods: ['GET', 'POST'], credentials: true },
    maxHttpBufferSize: 64 * 1024, // no inbound event needs more than a few hundred bytes
    pingInterval: 25_000,
    pingTimeout: 20_000,
    connectTimeout: 15_000,
  });
  void attachRedisAdapter(io);

  // The default namespace is unused; refuse it so it can't be a side channel.
  io.of('/').use((_socket, next) => next(new Error('Use a feature namespace')));

  for (const [name, register] of Object.entries(REGISTER) as [NamespaceName, (ns: Namespace) => void][]) {
    const ns = io.of(name);
    ns.use(globalSocketRateLimiter);
    ns.use(authenticateHandshake(NS_ACCESS[name]));
    ns.on('connection', (socket) => {
      installSocketBudget(socket);
      const { userId, sessionId } = socket.data;
      if (userId) socket.join(rooms.user(userId));
      if (sessionId) socket.join(rooms.session(sessionId));
    });
    register(ns);
    namespaces.set(name, ns);
  }
  return io;
};

export const closeSocket = async () => {
  if (!io) return;
  const s = io;
  io = null;
  namespaces.clear();
  await new Promise<void>((r) => s.close(() => r()));
};

// ── Revocation ─────────────────────────────────────────────────────────────

/** Kick every live socket of a session (logout, revoke). Works across nodes via the adapter. */
export const disconnectSessionSockets = (sessionId: string) => {
  for (const ns of namespaces.values()) ns.in(rooms.session(sessionId)).disconnectSockets(true);
};

/** Kick every live socket of a user (suspend, close, role change). */
export const disconnectUserSockets = (userId: string) => {
  for (const ns of namespaces.values()) ns.in(rooms.user(userId)).disconnectSockets(true);
};

// ── Best-effort accessors ──────────────────────────────────────────────────

/**
 * Inert stand-in when sockets are not running: chaining (`to`, `in`, `except`)
 * returns itself and every other call is a no-op.
 */
const inert: Namespace = new Proxy(function () {} as unknown as Namespace, {
  get: (_t, prop) => {
    if (prop === 'then') return undefined; // not a thenable
    if (prop === 'to' || prop === 'in' || prop === 'except' || prop === 'of' || prop === 'volatile' || prop === 'local' || prop === 'compress' || prop === 'timeout') {
      return () => inert;
    }
    if (prop === 'fetchSockets') return async () => [];
    return () => false;
  },
});

const nsOrInert = (name: NamespaceName): Namespace => namespaces.get(name) ?? inert;

/** Raw server (throws before init — prefer the namespace accessors). */
export const getIO = () => {
  if (!io) throw new Error('Socket.io not initialized!');
  return io;
};
export const isSocketReady = () => io !== null;

export const getBookingNamespace         = () => nsOrInert(NS.booking);
export const getSupportMessagesNamespace = () => nsOrInert(NS.supportMessages);
export const getSupportListNamespace     = () => nsOrInert(NS.supportList);
export const getHashtagNamespace         = () => nsOrInert(NS.hashtag);
export const getChatMessagesNamespace    = () => nsOrInert(NS.chatMessages);
export const getChatListNamespace        = () => nsOrInert(NS.chatList);
export const getNotificationNamespace    = () => nsOrInert(NS.notifications);
export const getPresenceNamespace        = () => nsOrInert(NS.presence);

/**
 * Broadcast a seat update to everyone viewing a showtime. Only the server
 * emits seat state, after the REST write committed — clients cannot.
 */
export const emitSeatEvent = (showtimeId: string, event: 'seat_locked' | 'seat_released' | 'seat_booked', payload: SeatEvent) => {
  try {
    nsOrInert(NS.booking).to(rooms.showtime(showtimeId)).emit(event, payload);
  } catch (err) {
    console.error('[socket] seat emit failed:', err);
  }
};
