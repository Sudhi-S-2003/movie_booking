import type { Socket } from 'socket.io';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Ack, ClientToServerEvents, SocketErrorCode } from './events.js';

/**
 * Inbound event guards: every client → server event goes through `onEvent`,
 * which validates the payload with zod, applies a per-socket token bucket and
 * never lets a handler error escape (an async throw would otherwise become an
 * unhandled rejection).
 */

export class TokenBucket {
  private tokens: number;
  private last = Date.now();
  constructor(private readonly capacity: number, private readonly perSec: number) {
    this.tokens = capacity;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSec);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export interface EventLimit { burst: number; perSec: number }

/** Presets for chatty events. */
export const LIMITS = {
  join:   { burst: 20, perSec: 2 },   // room join / leave spam
  typing: { burst: 5,  perSec: 1 },   // client throttles to ~1 per 2 s anyway
} satisfies Record<string, EventLimit>;

/** Whole-socket packet budget, regardless of event name (unknown events too). */
const SOCKET_BUDGET: EventLimit = { burst: 60, perSec: 20 };
/** Disconnect sockets that keep hammering after being throttled. */
const MAX_DROPS = 500;

export const objectId = z.string().refine((v) => mongoose.isValidObjectId(v) && /^[a-f0-9]{24}$/i.test(v), 'invalid id');

const reply = (ack: unknown, res: Parameters<Ack>[0]) => {
  if (typeof ack === 'function') {
    try { (ack as Ack)(res); } catch { /* client gone */ }
  }
};
export const deny = (ack: unknown, code: SocketErrorCode) => reply(ack, { ok: false, code });
export const allow = (ack: unknown) => reply(ack, { ok: true });

/** Install the per-socket packet budget. Call once per connection. */
export const installSocketBudget = (socket: Socket) => {
  const bucket = new TokenBucket(SOCKET_BUDGET.burst, SOCKET_BUDGET.perSec);
  let drops = 0;
  socket.use((packet, next) => {
    if (bucket.take()) return next();
    drops += 1;
    const ack = packet[packet.length - 1];
    deny(ack, 'RATE_LIMITED');
    if (drops > MAX_DROPS) socket.disconnect(true);
    // Not calling next() drops the packet silently.
  });
};

type EventName = keyof ClientToServerEvents & string;

/**
 * Register a validated, rate-limited handler. The handler receives the parsed
 * payload and the ack callback (if the client sent one).
 */
export const onEvent = <S extends z.ZodType>(
  socket: Socket,
  event: EventName,
  schema: S,
  handler: (data: z.infer<S>, ack: unknown) => unknown,
  limit?: EventLimit,
) => {
  const bucket = limit ? new TokenBucket(limit.burst, limit.perSec) : null;
  socket.on(event, (...args: unknown[]) => {
    const ack = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
    if (bucket && !bucket.take()) return deny(ack, 'RATE_LIMITED');
    const parsed = schema.safeParse(args[0]);
    if (!parsed.success) return deny(ack, 'INVALID');
    try {
      const r = handler(parsed.data, ack);
      if (r instanceof Promise) {
        r.catch((err: unknown) => {
          console.error(`[socket ${socket.nsp.name}] ${event} failed:`, err);
          deny(ack, 'INVALID');
        });
      }
    } catch (err) {
      console.error(`[socket ${socket.nsp.name}] ${event} failed:`, err);
      deny(ack, 'INVALID');
    }
  });
};
