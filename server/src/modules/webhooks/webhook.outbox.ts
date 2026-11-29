// ─────────────────────────────────────────────────────────────────────────────
// webhook.outbox — transactional outbox for outgoing webhook events.
//
// Problem: publishing a webhook after the domain write commits loses the
// event when the process dies between the commit and the publish.
//
//   stageWebhookEvent(event, scope, data, session)
//       Inside a transaction: writes an OutboxEvent in the SAME transaction
//       as the domain change. Call `kickOutbox(id)` after commit for low
//       latency; if the process dies first, the dispatcher picks it up.
//   recordWebhookEvent(event, scope, data)
//       No transaction on the caller's path: writes the OutboxEvent right
//       after the domain write (best effort — the window is one insert).
//
//   dispatchOutboxEvent(id)   claim one pending event (lease), fan out to
//                             endpoints (webhook.publisher), mark it sent.
//   dispatchPendingOutbox()   sweep: everything pending whose nextAttemptAt
//                             has passed. Run by the worker (src/worker.ts)
//                             and by the API process as an in-process
//                             fallback (src/server.ts) — the lease makes
//                             concurrent dispatchers safe.
//
// Idempotency: the OutboxEvent _id IS the webhook event id (X-Webhook-Id),
// and deliveries are unique per (endpoint, eventId) — re-dispatching an
// event that was half-processed never creates duplicate deliveries.
// Failed fan-outs retry with backoff persisted in Mongo (nextAttemptAt).
// ─────────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'node:crypto';
import mongoose, { Schema, type ClientSession } from 'mongoose';
import type { WebhookEventName, WebhookScope } from './webhook.events.js';

export type OutboxStatus = 'pending' | 'sent' | 'failed';

export interface IOutboxEvent {
  _id:           string;
  event:         string;
  scope:         WebhookScope;
  data:          unknown;
  status:        OutboxStatus;
  attempts:      number;
  nextAttemptAt: Date;
  lastError?:    string | null;
  sentAt?:       Date | null;
  createdAt:     Date;
  updatedAt:     Date;
}

const OutboxEventSchema = new Schema<IOutboxEvent>(
  {
    _id:           { type: String, required: true },
    event:         { type: String, required: true },
    scope:         { type: Schema.Types.Mixed, required: true },
    data:          { type: Schema.Types.Mixed },
    status:        { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
    attempts:      { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    lastError:     { type: String, default: null },
    sentAt:        { type: Date, default: null },
  },
  { timestamps: true, minimize: false },
);

// Dispatcher sweep: oldest due pending events first.
OutboxEventSchema.index({ status: 1, nextAttemptAt: 1 });
// Retention: sent events are kept 7 days for diagnostics (pending never expire).
OutboxEventSchema.index({ sentAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

export const OutboxEvent = mongoose.model<IOutboxEvent>('OutboxEvent', OutboxEventSchema);

/** How long a claimed event is hidden from other dispatchers. */
export const OUTBOX_LEASE_MS = 60_000;
export const OUTBOX_MAX_ATTEMPTS = 10;
/** Backoff for failed fan-outs: 5s, 10s, 20s … capped at 10 min. */
export const outboxBackoffMs = (attempts: number): number => Math.min(5_000 * 2 ** Math.max(0, attempts - 1), 10 * 60_000);

const newDoc = (event: string, scope: WebhookScope, data: unknown) => ({
  _id: randomUUID(), event, scope, data, status: 'pending' as const, attempts: 0, nextAttemptAt: new Date(),
});

/** Write an outbox row inside the caller's transaction. Returns the event id. */
export const stageWebhookEvent = async (
  event: WebhookEventName,
  scope: WebhookScope,
  data: unknown,
  session: ClientSession | null | undefined,
): Promise<string> => {
  const doc = newDoc(event, scope, data);
  await OutboxEvent.create([doc], session ? { session } : {});
  return doc._id;
};

/** Write an outbox row outside a transaction (immediately after the domain write). */
export const recordWebhookEvent = async (event: WebhookEventName, scope: WebhookScope, data: unknown): Promise<string> =>
  stageWebhookEvent(event, scope, data, null);

type Dispatcher = (event: WebhookEventName, scope: WebhookScope, data: unknown, eventId: string) => Promise<unknown>;
let fanOut: Dispatcher | null = null;
/** Wired by webhook.publisher (avoids an import cycle). */
export const setOutboxDispatcher = (fn: Dispatcher): void => { fanOut = fn; };

/**
 * Claim and dispatch one event. Returns true when it was sent by this call.
 * Safe to call concurrently / repeatedly for the same id.
 */
export const dispatchOutboxEvent = async (eventId: string): Promise<boolean> => {
  if (!fanOut) return false;
  const now = new Date();
  const claimed = await OutboxEvent.findOneAndUpdate(
    { _id: eventId, status: 'pending', nextAttemptAt: { $lte: now } },
    { $set: { nextAttemptAt: new Date(now.getTime() + OUTBOX_LEASE_MS) } },
    { returnDocument: 'after' },
  ).lean();
  if (!claimed) return false;
  return runClaimed(claimed);
};

const runClaimed = async (claimed: Pick<IOutboxEvent, '_id' | 'event' | 'scope' | 'data' | 'attempts'>): Promise<boolean> => {
  try {
    await fanOut!(claimed.event as WebhookEventName, claimed.scope, claimed.data, claimed._id);
    await OutboxEvent.updateOne(
      { _id: claimed._id },
      { $set: { status: 'sent', sentAt: new Date(), lastError: null }, $inc: { attempts: 1 } },
    );
    return true;
  } catch (err) {
    const attempts = claimed.attempts + 1;
    const failed = attempts >= OUTBOX_MAX_ATTEMPTS;
    await OutboxEvent.updateOne(
      { _id: claimed._id },
      {
        $set: {
          attempts,
          status: failed ? 'failed' : 'pending',
          nextAttemptAt: new Date(Date.now() + outboxBackoffMs(attempts)),
          lastError: String((err as Error)?.message ?? err).slice(0, 300),
        },
      },
    ).catch(() => undefined);
    console.warn(`[webhooks] outbox ${claimed._id} (${claimed.event}) fan-out failed (attempt ${attempts}):`, (err as Error)?.message);
    return false;
  }
};

/** Sweep due pending events (oldest first). Returns how many were sent. */
export const dispatchPendingOutbox = async (limit = 100): Promise<number> => {
  if (!fanOut) return 0;
  let sent = 0;
  for (let i = 0; i < limit; i += 1) {
    const now = new Date();
    const claimed = await OutboxEvent.findOneAndUpdate(
      { status: 'pending', nextAttemptAt: { $lte: now } },
      { $set: { nextAttemptAt: new Date(now.getTime() + OUTBOX_LEASE_MS) } },
      { sort: { nextAttemptAt: 1 }, returnDocument: 'after' },
    ).lean();
    if (!claimed) break;
    if (await runClaimed(claimed)) sent += 1;
  }
  return sent;
};

/** Low-latency path after commit; the sweep is the safety net. */
export const kickOutbox = (eventId: string | null | undefined): void => {
  if (!eventId) return;
  setImmediate(() => {
    dispatchOutboxEvent(eventId).catch((err) => console.warn('[webhooks] outbox kick failed:', (err as Error)?.message));
  });
};
