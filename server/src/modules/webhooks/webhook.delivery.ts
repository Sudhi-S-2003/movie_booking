// ─────────────────────────────────────────────────────────────────────────────
// webhook.delivery — one HTTP attempt for a WebhookDelivery, plus bookkeeping.
//
//   • SSRF-safe: the URL is re-validated (https, public address, default port)
//     with the shared guard from utils/safeFetch.util on EVERY attempt, and
//     redirects are not followed (a 3xx counts as a failure).
//   • 10 s timeout; response body snippet capped at 1 KB.
//   • 2xx → success, endpoint failure counter reset.
//   • otherwise the attempt throws so BullMQ retries with backoff; when the
//     final attempt fails the delivery is marked `failed` and the endpoint's
//     consecutive-failure counter is incremented — at
//     WEBHOOK_MAX_CONSECUTIVE_FAILURES the endpoint is auto-disabled.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose from 'mongoose';
import { assertPublicUrl } from '../../utils/safeFetch.util.js';
import { env } from '../../env.js';
import { WebhookDelivery, WebhookEndpoint } from './webhook.models.js';
import { buildSignedHeaders, decryptSecret } from './webhook.signer.js';

export const DELIVERY_TIMEOUT_MS = 10_000;
export const MAX_ATTEMPTS = 6;
/** Base delay for exponential backoff: 10s, 20s, 40s, 80s, 160s. */
export const BACKOFF_BASE_MS = 10_000;

export class DeliveryAttemptError extends Error {}

const snippet = async (res: Response): Promise<string> => {
  try {
    const text = await res.text();
    return text.slice(0, 1024);
  } catch {
    return '';
  }
};

/**
 * Run one attempt. Resolves on success or on a terminal skip (endpoint
 * deleted / disabled); throws DeliveryAttemptError on a retryable failure.
 * `isFinalAttempt` lets the caller tell us when retries are exhausted.
 */
export const attemptDelivery = async (deliveryId: string, isFinalAttempt: boolean): Promise<void> => {
  if (!mongoose.isValidObjectId(deliveryId)) return;
  const delivery = await WebhookDelivery.findById(deliveryId);
  if (!delivery || delivery.status === 'success') return;

  const endpoint = await WebhookEndpoint.findById(delivery.endpointId).select('+secretEnc');
  if (!endpoint || !endpoint.active) {
    delivery.status = 'failed';
    delivery.error = endpoint ? 'Endpoint disabled' : 'Endpoint deleted';
    await delivery.save();
    return;
  }

  const started = Date.now();
  let status: number | null = null;
  let body: string | null = null;
  let error: string | null = null;

  try {
    const url = await assertPublicUrl(endpoint.url);
    if (url.protocol !== 'https:') throw new Error('Only https endpoints are allowed');
    const headers = buildSignedHeaders({
      secret: decryptSecret(endpoint.secretEnc),
      eventId: delivery.eventId,
      event: delivery.event,
      body: delivery.payload,
    });
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: delivery.payload,
      redirect: 'manual',
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    status = res.status;
    body = await snippet(res);
    if (status < 200 || status >= 300) error = `HTTP ${status}`;
  } catch (e) {
    error = (e as Error)?.name === 'TimeoutError' ? 'Timed out after 10s' : String((e as Error)?.message ?? e).slice(0, 300);
  }

  const now = new Date();
  delivery.attempts += 1;
  delivery.lastAttemptAt = now;
  delivery.durationMs = Date.now() - started;
  delivery.responseStatus = status;
  delivery.responseBody = body;
  delivery.error = error;

  if (!error) {
    delivery.status = 'success';
    delivery.deliveredAt = now;
    await delivery.save();
    await WebhookEndpoint.updateOne(
      { _id: endpoint._id },
      { $set: { consecutiveFailures: 0, lastDeliveryAt: now, lastSuccessAt: now } },
    );
    return;
  }

  delivery.status = isFinalAttempt ? 'failed' : 'retrying';
  await delivery.save();
  await WebhookEndpoint.updateOne({ _id: endpoint._id }, { $set: { lastDeliveryAt: now } });

  if (isFinalAttempt) {
    await recordFinalFailure(String(endpoint._id));
    return;
  }
  throw new DeliveryAttemptError(error);
};

/** Count an exhausted delivery against the endpoint; auto-disable at the threshold. */
export const recordFinalFailure = async (endpointId: string): Promise<void> => {
  const updated = await WebhookEndpoint.findOneAndUpdate(
    { _id: endpointId },
    { $inc: { consecutiveFailures: 1 } },
    { returnDocument: 'after', projection: { consecutiveFailures: 1, active: 1 } },
  ).lean();
  if (updated && updated.active && updated.consecutiveFailures >= env.WEBHOOK_MAX_CONSECUTIVE_FAILURES) {
    await WebhookEndpoint.updateOne(
      { _id: endpointId, active: true },
      {
        $set: {
          active: false,
          disabledAt: new Date(),
          disabledReason: `Disabled after ${updated.consecutiveFailures} consecutive failed deliveries`,
        },
      },
    );
    console.warn(`[webhooks] endpoint ${endpointId} auto-disabled after ${updated.consecutiveFailures} failures`);
  }
};
