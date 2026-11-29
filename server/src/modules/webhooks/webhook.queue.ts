// ─────────────────────────────────────────────────────────────────────────────
// webhook.queue — BullMQ queue for webhook deliveries, with graceful degradation.
//
// Delivery mode (see `chooseDeliveryMode`, unit-tested):
//   queue   Redis connection is ready → BullMQ job, 6 attempts, exponential
//           backoff; processed by the worker process (src/worker.ts).
//   inline  Redis unavailable outside tests → in-process attempt now; retry
//           state persisted on the delivery (nextAttemptAt) and picked up by
//           sweepInlineDeliveries (outbox dispatcher loop) — survives restarts.
//   skip    NODE_ENV=test → nothing leaves the process; the delivery row
//           stays `pending` so tests can assert on the fan-out decision.
//
// Enqueueing never throws to callers.
// ─────────────────────────────────────────────────────────────────────────────

import { Queue } from 'bullmq';
import { getRedisConnection, isRedisAvailable } from '../../queues/connection.js';
import { env } from '../../env.js';
import { attemptDelivery, MAX_ATTEMPTS, BACKOFF_BASE_MS } from './webhook.delivery.js';
import { WebhookDelivery } from './webhook.models.js';

export const WEBHOOK_QUEUE_NAME = 'webhook-deliveries';

export interface WebhookJob {
  deliveryId: string;
}

export type DeliveryMode = 'queue' | 'inline' | 'skip';

/** Pure decision used by `enqueueDelivery`. */
export const chooseDeliveryMode = (args: { nodeEnv: string; redisReady: boolean }): DeliveryMode => {
  if (args.nodeEnv === 'test') return 'skip';
  return args.redisReady ? 'queue' : 'inline';
};

let queue: Queue<WebhookJob> | null = null;

const getQueue = (): Queue<WebhookJob> | null => {
  if (queue) return queue;
  const connection = getRedisConnection();
  if (!connection) return null;
  queue = new Queue<WebhookJob>(WEBHOOK_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: MAX_ATTEMPTS,
      backoff: { type: 'exponential', delay: BACKOFF_BASE_MS },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    },
  });
  return queue;
};

/** Open the Redis connection early so the first event can use the queue. */
export const warmWebhookQueue = (): void => {
  if (env.NODE_ENV === 'test') return;
  getRedisConnection();
};

/** Hide a claimed inline delivery from other sweepers for this long. */
export const INLINE_LEASE_MS = 120_000;

/** When the next inline attempt is due after `attemptsSoFar` failed attempts. */
export const nextInlineAttemptAt = (attemptsSoFar: number, now = Date.now()): Date =>
  new Date(now + BACKOFF_BASE_MS * 2 ** Math.max(0, attemptsSoFar - 1));

/**
 * One inline (no-Redis) attempt. Retry state lives in Mongo
 * (`WebhookDelivery.nextAttemptAt`), not in timers, so a restart never loses
 * a pending retry: `sweepInlineDeliveries` picks up whatever is due.
 */
export const runInlineAttempt = async (deliveryId: string): Promise<void> => {
  const d = await WebhookDelivery.findOneAndUpdate(
    { _id: deliveryId, status: { $in: ['pending', 'retrying'] } },
    { $set: { nextAttemptAt: new Date(Date.now() + INLINE_LEASE_MS) } },
    { projection: { attempts: 1 }, returnDocument: 'after' },
  ).lean();
  if (!d) return;
  const isFinal = d.attempts + 1 >= MAX_ATTEMPTS;
  try {
    await attemptDelivery(deliveryId, isFinal);
    await WebhookDelivery.updateOne({ _id: deliveryId }, { $set: { nextAttemptAt: null } });
  } catch {
    await WebhookDelivery.updateOne(
      { _id: deliveryId, status: 'retrying' },
      { $set: { nextAttemptAt: nextInlineAttemptAt(d.attempts + 1) } },
    ).catch(() => undefined);
  }
};

const runInline = (deliveryId: string): void => {
  runInlineAttempt(deliveryId).catch((err) => console.warn('[webhooks] inline attempt failed:', (err as Error)?.message));
};

/**
 * Deliver inline retries that are due (only when Redis is unavailable —
 * with Redis, BullMQ owns retries). Called by the outbox dispatcher loop.
 */
export const sweepInlineDeliveries = async (limit = 50): Promise<number> => {
  if (env.NODE_ENV === 'test' || isRedisAvailable()) return 0;
  let n = 0;
  for (; n < limit; n += 1) {
    const due = await WebhookDelivery.findOne(
      { status: { $in: ['pending', 'retrying'] }, nextAttemptAt: { $ne: null, $lte: new Date() } },
      { _id: 1 },
    ).sort({ nextAttemptAt: 1 }).lean();
    if (!due) break;
    await runInlineAttempt(String(due._id));
  }
  return n;
};

export const enqueueDelivery = async (deliveryId: string): Promise<DeliveryMode> => {
  const mode = chooseDeliveryMode({ nodeEnv: env.NODE_ENV, redisReady: isRedisAvailable() });
  try {
    if (mode === 'queue') {
      const q = getQueue();
      if (q) {
        // The shared connection uses maxRetriesPerRequest=null (BullMQ
        // requirement), so a dropped Redis would park `add` forever — cap it.
        await Promise.race([
          q.add('deliver', { deliveryId }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('enqueue timeout')), 3000).unref?.()),
        ]);
        return 'queue';
      }
      runInline(deliveryId);
      return 'inline';
    }
    if (mode === 'inline') runInline(deliveryId);
  } catch (err) {
    console.warn('[webhooks] enqueue failed, delivering inline:', (err as Error)?.message);
    runInline(deliveryId);
    return 'inline';
  }
  return mode;
};
