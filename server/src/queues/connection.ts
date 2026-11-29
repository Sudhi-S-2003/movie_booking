/**
 * Shared Redis/IORedis connection for BullMQ queues and workers.
 *
 * All queues and workers import from here so there's exactly one
 * connection configuration. Falls back gracefully if Redis is down
 * (notifications degrade, app keeps running).
 */
import IORedis from 'ioredis';
import type { Redis } from 'ioredis';
import { env } from '../env.js';

let connection: Redis | null = null;
let connectionFailed = false;

export const getRedisConnection = (): Redis | null => {
  if (connectionFailed) return null;
  if (connection) return connection;

  try {
    const RedisConstructor = (IORedis as any).default ?? IORedis;
    connection = new RedisConstructor(env.REDIS_URL, {
      maxRetriesPerRequest: null, // required by BullMQ
      enableReadyCheck:     false,
      retryStrategy:        (times: number) => Math.min(times * 200, 5000),
    }) as Redis;

    // ioredis emits an error on every retry (every few seconds while Redis is
    // down). Log once per outage, with a reason that is never blank, and again
    // when it recovers. AggregateError (IPv4 + IPv6 refused) has an empty
    // message, so fall back to its code.
    let down = false;
    connection.on('error', (err: Error & { code?: string; errors?: Array<{ code?: string }> }) => {
      if (down) return;
      down = true;
      const reason = err.message || err.code || err.errors?.[0]?.code || err.name;
      console.warn(`[Redis] Unavailable (${reason}). Queued jobs wait until it is back; retrying quietly. Set REDIS_URL to a reachable Redis.`);
    });

    connection.on('ready', () => {
      console.log(down ? '[Redis] Reconnected' : '[Redis] Connected successfully');
      down = false;
    });

    return connection;
  } catch (e: any) {
    console.warn('[Redis] Failed to create connection:', e?.message);
    connectionFailed = true;
    return null;
  }
};

/** Check if Redis is available. */
export const isRedisAvailable = (): boolean =>
  connection !== null && connection.status === 'ready';
