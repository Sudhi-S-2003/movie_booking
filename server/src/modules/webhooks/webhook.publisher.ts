// ─────────────────────────────────────────────────────────────────────────────
// webhook.publisher — the only entry point domain code uses.
//
//   publishWebhookEvent(event, scope, data)
//     Call AFTER the domain write has committed. Writes an OutboxEvent
//     (webhook.outbox) and dispatches it on a later tick; never throws.
//     Inside a transaction use stageWebhookEvent + kickOutbox instead.
//
//   dispatchWebhookEvent(...)   awaitable version (tests, scripts)
//   sendTestEvent(endpointId)   synthetic `webhook.test` to one endpoint
//   redeliver(deliveryId)       re-send the stored body (new signature/ts)
// ─────────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { WebhookDelivery, WebhookEndpoint } from './webhook.models.js';
import { resolveEndpointsForEvent } from './webhook.scope.js';
import { enqueueDelivery } from './webhook.queue.js';
import { TEST_EVENT, type WebhookEventName, type WebhookScope } from './webhook.events.js';
import { kickOutbox, recordWebhookEvent, setOutboxDispatcher } from './webhook.outbox.js';

export const buildEventBody = (eventId: string, event: string, data: unknown, createdAt = new Date()): string =>
  JSON.stringify({ id: eventId, type: event, createdAt: createdAt.toISOString(), data });

const createDeliveries = async (
  endpoints: ReadonlyArray<{ _id: mongoose.Types.ObjectId; ownerId: mongoose.Types.ObjectId }>,
  eventId: string,
  event: string,
  payload: string,
): Promise<string[]> => {
  if (endpoints.length === 0) return [];
  const docs = endpoints.map((e) => ({ endpointId: e._id, ownerId: e.ownerId, eventId, event, payload, status: 'pending' as const }));
  try {
    const inserted = await WebhookDelivery.insertMany(docs, { ordered: false });
    return inserted.map((d) => String(d._id));
  } catch (err) {
    // Duplicate (endpoint, eventId) = already fanned out; keep the rest.
    const e = err as { insertedDocs?: Array<{ _id: unknown }>; code?: number };
    if (e.insertedDocs) return e.insertedDocs.map((d) => String(d._id));
    throw err;
  }
};

/** Awaitable fan-out. Returns the created delivery ids. */
export const dispatchWebhookEvent = async (
  event: WebhookEventName,
  scope: WebhookScope,
  data: unknown,
  eventId: string = randomUUID(),
): Promise<string[]> => {
  const endpoints = await resolveEndpointsForEvent(event, scope);
  if (endpoints.length === 0) return [];
  const ids = await createDeliveries(endpoints, eventId, event, buildEventBody(eventId, event, data));
  await Promise.all(ids.map((id) => enqueueDelivery(id)));
  return ids;
};

// The outbox dispatcher fans out through the same idempotent path.
setOutboxDispatcher(dispatchWebhookEvent);

/**
 * Publish after the domain write committed (no transaction on the caller's
 * path). Persists an OutboxEvent first, then dispatches it on a later tick;
 * if the process dies in between, the outbox sweep delivers it. Never
 * throws; callers may ignore the returned promise. Inside a transaction use
 * `stageWebhookEvent(..., session)` + `kickOutbox(id)` instead.
 */
export const publishWebhookEvent = (event: WebhookEventName, scope: WebhookScope, data: unknown): Promise<string | null> =>
  recordWebhookEvent(event, scope, data)
    .then((id) => { kickOutbox(id); return id; })
    .catch((err) => {
      console.warn(`[webhooks] failed to record ${event}:`, (err as Error)?.message ?? err);
      return null;
    });

export const sendTestEvent = async (endpointId: string): Promise<string | null> => {
  const ep = await WebhookEndpoint.findById(endpointId, { _id: 1, ownerId: 1 }).lean();
  if (!ep) return null;
  const eventId = randomUUID();
  const [id] = await createDeliveries(
    [{ _id: ep._id as mongoose.Types.ObjectId, ownerId: ep.ownerId as mongoose.Types.ObjectId }],
    eventId,
    TEST_EVENT,
    buildEventBody(eventId, TEST_EVENT, { message: 'This is a test event.', endpointId: String(ep._id) }),
  );
  if (id) await enqueueDelivery(id);
  return id ?? null;
};

/** Reset a delivery and enqueue it again (same body + event id, fresh signature). */
export const redeliver = async (deliveryId: string): Promise<boolean> => {
  const res = await WebhookDelivery.updateOne(
    { _id: deliveryId },
    { $set: { status: "pending", error: null, nextAttemptAt: new Date() } },
  );
  if (res.matchedCount === 0) return false;
  await enqueueDelivery(deliveryId);
  return true;
};
