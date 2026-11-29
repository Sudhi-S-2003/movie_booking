// ─────────────────────────────────────────────────────────────────────────────
// Outgoing webhook models
//
//   WebhookEndpoint  — an account's registered receiver (https URL, event
//                      subset, active flag, encrypted signing secret,
//                      consecutive-failure counter for auto-disable).
//   WebhookDelivery  — one row per (endpoint, event): the exact body sent,
//                      status, attempts, last response code. TTL 30 days.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose, { Schema } from 'mongoose';
import { WEBHOOK_EVENTS } from './webhook.events.js';

export interface IWebhookEndpoint {
  ownerId:             mongoose.Types.ObjectId;
  url:                 string;
  description?:        string;
  events:              string[];
  active:              boolean;
  /** AES-256-GCM ciphertext of the signing secret (needed in clear to sign). */
  secretEnc:           string;
  /** Last 4 chars of the secret, for display only. */
  secretHint:          string;
  consecutiveFailures: number;
  disabledReason?:     string | null;
  disabledAt?:         Date | null;
  lastDeliveryAt?:     Date | null;
  lastSuccessAt?:      Date | null;
  createdAt:           Date;
  updatedAt:           Date;
}

const WebhookEndpointSchema = new Schema<IWebhookEndpoint>(
  {
    ownerId:     { type: Schema.Types.ObjectId, ref: 'User', required: true },
    url:         { type: String, required: true, trim: true },
    description: { type: String, trim: true, maxlength: 200 },
    events:      { type: [String], enum: [...WEBHOOK_EVENTS], required: true },
    active:      { type: Boolean, default: true },
    secretEnc:   { type: String, required: true, select: false },
    secretHint:  { type: String, required: true },
    consecutiveFailures: { type: Number, default: 0 },
    disabledReason: { type: String, default: null },
    disabledAt:     { type: Date, default: null },
    lastDeliveryAt: { type: Date, default: null },
    lastSuccessAt:  { type: Date, default: null },
  },
  { timestamps: true },
);

// My endpoints, newest first.
WebhookEndpointSchema.index({ ownerId: 1, createdAt: -1 });
// Fan-out: active endpoints subscribed to an event (multikey on events).
WebhookEndpointSchema.index({ events: 1, active: 1 });

export type DeliveryStatus = 'pending' | 'retrying' | 'success' | 'failed';

export interface IWebhookDelivery {
  endpointId:      mongoose.Types.ObjectId;
  ownerId:         mongoose.Types.ObjectId;
  /** Stable per event; receivers dedupe on it (X-Webhook-Id). */
  eventId:         string;
  event:           string;
  /** Exact JSON body; redeliveries resend the same bytes (re-signed). */
  payload:         string;
  status:          DeliveryStatus;
  attempts:        number;
  responseStatus?: number | null;
  responseBody?:   string | null;
  error?:          string | null;
  durationMs?:     number | null;
  lastAttemptAt?:  Date | null;
  deliveredAt?:    Date | null;
  /**
   * Next attempt due (inline / no-Redis mode). Persisted so retries survive
   * restarts; null once delivered. See webhook.queue sweepInlineDeliveries.
   */
  nextAttemptAt?:  Date | null;
  createdAt:       Date;
  updatedAt:       Date;
}

const WebhookDeliverySchema = new Schema<IWebhookDelivery>(
  {
    endpointId:     { type: Schema.Types.ObjectId, ref: 'WebhookEndpoint', required: true },
    ownerId:        { type: Schema.Types.ObjectId, ref: 'User', required: true },
    eventId:        { type: String, required: true },
    event:          { type: String, required: true },
    payload:        { type: String, required: true },
    status:         { type: String, enum: ['pending', 'retrying', 'success', 'failed'], default: 'pending' },
    attempts:       { type: Number, default: 0 },
    responseStatus: { type: Number, default: null },
    responseBody:   { type: String, default: null },
    error:          { type: String, default: null },
    durationMs:     { type: Number, default: null },
    lastAttemptAt:  { type: Date, default: null },
    deliveredAt:    { type: Date, default: null },
    nextAttemptAt:  { type: Date, default: () => new Date() },
  },
  { timestamps: true },
);

// One delivery per (endpoint, event) → fan-out is idempotent.
WebhookDeliverySchema.index({ endpointId: 1, eventId: 1 }, { unique: true });
// Delivery log page.
WebhookDeliverySchema.index({ endpointId: 1, createdAt: -1 });
// Inline retry sweep (no-Redis mode).
WebhookDeliverySchema.index({ status: 1, nextAttemptAt: 1 });
// Retention: 30 days.
WebhookDeliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export const WebhookEndpoint = mongoose.model<IWebhookEndpoint>('WebhookEndpoint', WebhookEndpointSchema);
export const WebhookDelivery = mongoose.model<IWebhookDelivery>('WebhookDelivery', WebhookDeliverySchema);
