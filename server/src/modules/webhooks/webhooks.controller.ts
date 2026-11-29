// ─────────────────────────────────────────────────────────────────────────────
// Outgoing webhook endpoint management — /api/webhooks/endpoints
//
// Every route is scoped to the authenticated account's own endpoints; another
// account's endpoint id answers 404. The signing secret is returned only by
// create and rotate-secret.
// ─────────────────────────────────────────────────────────────────────────────

import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { actorOf, asyncHandler, ok, parse } from '../../core/http/handler.js';
import { Errors } from '../../core/http/errors.js';
import { WebhookDelivery, WebhookEndpoint, type IWebhookEndpoint } from './webhook.models.js';
import { WEBHOOK_EVENTS } from './webhook.events.js';
import { encryptSecret, generateSecret } from './webhook.signer.js';
import { redeliver, sendTestEvent } from './webhook.publisher.js';
import { parsePage, buildPageEnvelope } from '../../utils/pagination.js';
import { isPrivateAddress } from '../../utils/safeFetch.util.js';
import net from 'node:net';

const MAX_ENDPOINTS_PER_ACCOUNT = 20;

/**
 * Static URL checks at registration time (no DNS: the full SSRF guard,
 * including resolution, runs on every delivery attempt).
 */
const httpsUrl = z.string().trim().max(2048).refine((raw) => {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return false;
    if (net.isIP(host) && isPrivateAddress(host)) return false;
    return true;
  } catch {
    return false;
  }
}, 'Must be a public https URL on the default port');

const eventsSchema = z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(WEBHOOK_EVENTS.length)
  .transform((a) => [...new Set(a)]);

const createSchema = z.object({
  url: httpsUrl,
  events: eventsSchema,
  description: z.string().trim().max(200).optional(),
  active: z.boolean().optional(),
}).strict();

const updateSchema = z.object({
  url: httpsUrl.optional(),
  events: eventsSchema.optional(),
  description: z.string().trim().max(200).optional(),
  active: z.boolean().optional(),
}).strict();

type EndpointLike = Pick<IWebhookEndpoint, 'url' | 'description' | 'events' | 'active' | 'secretHint' | 'consecutiveFailures' | 'disabledReason' | 'disabledAt' | 'lastDeliveryAt' | 'lastSuccessAt' | 'createdAt' | 'updatedAt'> & { _id: unknown };

const serialize = (e: EndpointLike) => ({
  id: String(e._id),
  url: e.url,
  description: e.description ?? null,
  events: e.events,
  active: e.active,
  secretHint: `…${e.secretHint}`,
  consecutiveFailures: e.consecutiveFailures,
  disabledReason: e.disabledReason ?? null,
  disabledAt: e.disabledAt ?? null,
  lastDeliveryAt: e.lastDeliveryAt ?? null,
  lastSuccessAt: e.lastSuccessAt ?? null,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
});

const ownEndpoint = async (req: Request) => {
  const actor = actorOf(req);
  const id = String(req.params.id);
  if (!mongoose.isValidObjectId(id)) throw Errors.notFound('Webhook endpoint');
  const ep = await WebhookEndpoint.findOne({ _id: id, ownerId: actor._id });
  if (!ep) throw Errors.notFound('Webhook endpoint');
  return ep;
};

export const listEndpoints = asyncHandler(async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const rows = await WebhookEndpoint.find({ ownerId: actor._id }).sort({ createdAt: -1 }).lean();
  ok(res, { endpoints: rows.map(serialize), availableEvents: WEBHOOK_EVENTS });
});

export const createEndpoint = asyncHandler(async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const body = parse(createSchema, req.body ?? {});
  const count = await WebhookEndpoint.countDocuments({ ownerId: actor._id });
  if (count >= MAX_ENDPOINTS_PER_ACCOUNT) throw Errors.conflict(`At most ${MAX_ENDPOINTS_PER_ACCOUNT} webhook endpoints per account`);

  const secret = generateSecret();
  const ep = await WebhookEndpoint.create({
    ownerId: actor._id,
    url: body.url,
    events: body.events,
    ...(body.description !== undefined && { description: body.description }),
    active: body.active ?? true,
    secretEnc: encryptSecret(secret),
    secretHint: secret.slice(-4),
  });
  // `secret` is shown exactly once.
  ok(res, { endpoint: serialize(ep), secret }, 201);
});

export const getEndpoint = asyncHandler(async (req: Request, res: Response) => {
  ok(res, { endpoint: serialize(await ownEndpoint(req)) });
});

export const updateEndpoint = asyncHandler(async (req: Request, res: Response) => {
  const body = parse(updateSchema, req.body ?? {});
  const ep = await ownEndpoint(req);
  if (body.url !== undefined) ep.url = body.url;
  if (body.events !== undefined) ep.events = body.events;
  if (body.description !== undefined) ep.description = body.description;
  if (body.active !== undefined) {
    ep.active = body.active;
    if (body.active) {
      // Re-enabling clears the auto-disable state.
      ep.consecutiveFailures = 0;
      ep.disabledAt = null;
      ep.disabledReason = null;
    }
  }
  await ep.save();
  ok(res, { endpoint: serialize(ep) });
});

export const deleteEndpoint = asyncHandler(async (req: Request, res: Response) => {
  const ep = await ownEndpoint(req);
  await Promise.all([ep.deleteOne(), WebhookDelivery.deleteMany({ endpointId: ep._id })]);
  ok(res, { deleted: true });
});

export const rotateSecret = asyncHandler(async (req: Request, res: Response) => {
  const ep = await ownEndpoint(req);
  const secret = generateSecret();
  ep.secretEnc = encryptSecret(secret);
  ep.secretHint = secret.slice(-4);
  await ep.save();
  ok(res, { endpoint: serialize(ep), secret });
});

export const testEndpoint = asyncHandler(async (req: Request, res: Response) => {
  const ep = await ownEndpoint(req);
  const deliveryId = await sendTestEvent(String(ep._id));
  ok(res, { deliveryId }, 202);
});

export const listDeliveries = asyncHandler(async (req: Request, res: Response) => {
  const ep = await ownEndpoint(req);
  const page = parsePage(req, 20);
  const filter = { endpointId: ep._id };
  const [rows, total] = await Promise.all([
    WebhookDelivery.find(filter, { payload: 0 }).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit).lean(),
    WebhookDelivery.countDocuments(filter),
  ]);
  ok(res, {
    deliveries: rows.map((d) => ({
      id: String(d._id), eventId: d.eventId, event: d.event, status: d.status, attempts: d.attempts,
      responseStatus: d.responseStatus ?? null, error: d.error ?? null, durationMs: d.durationMs ?? null,
      lastAttemptAt: d.lastAttemptAt ?? null, deliveredAt: d.deliveredAt ?? null, createdAt: d.createdAt,
    })),
    pagination: buildPageEnvelope(total, page),
  });
});

export const redeliverDelivery = asyncHandler(async (req: Request, res: Response) => {
  const ep = await ownEndpoint(req);
  const deliveryId = String(req.params.deliveryId);
  if (!mongoose.isValidObjectId(deliveryId)) throw Errors.notFound('Delivery');
  const exists = await WebhookDelivery.exists({ _id: deliveryId, endpointId: ep._id });
  if (!exists) throw Errors.notFound('Delivery');
  if (!ep.active) throw Errors.conflict('Endpoint is disabled; re-enable it first');
  await redeliver(deliveryId);
  ok(res, { deliveryId, status: 'pending' }, 202);
});
