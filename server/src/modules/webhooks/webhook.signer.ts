// ─────────────────────────────────────────────────────────────────────────────
// webhook.signer — secrets and signatures for OUTGOING webhooks.
//
// Wire contract (documented for receivers):
//   X-Webhook-Id         event id (stable across retries/redeliveries → dedupe)
//   X-Webhook-Event      event name, e.g. message.created
//   X-Webhook-Timestamp  unix seconds at send time
//   X-Webhook-Signature  sha256=<hex HMAC-SHA256(secret, `${timestamp}.${body}`)>
//
// Receivers recompute the HMAC over the RAW body bytes, compare in constant
// time and reject timestamps older than ~5 minutes (replay protection) — the
// same scheme our inbound verifier (integrations/webhookSignature.util.ts)
// accepts.
//
// Secrets must be available in clear to sign, so they are stored encrypted
// (AES-256-GCM) under the dedicated WEBHOOK_SECRET_KEY (key id stored with
// each secret, rotation supported), and shown to the account exactly once
// (create / rotate).
// ─────────────────────────────────────────────────────────────────────────────

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../../env.js';

export const HEADERS = {
  ID:        'X-Webhook-Id',
  EVENT:     'X-Webhook-Event',
  TIMESTAMP: 'X-Webhook-Timestamp',
  SIGNATURE: 'X-Webhook-Signature',
} as const;

// ── Secret encryption at rest (key ring) ────────────────────────────────────
//
// Ciphertext format: `k1:<keyId>:<iv>.<tag>.<ct>` (base64 parts). The key id
// (first 8 hex of sha256(key)) is stored with every secret, so after a key
// rotation each secret still names the key that can open it:
//   current   WEBHOOK_SECRET_KEY            (encrypts; dev default outside prod)
//   previous  WEBHOOK_SECRET_KEY_PREVIOUS   (decrypt only, during rotation)
// Rotation: move the old key to WEBHOOK_SECRET_KEY_PREVIOUS and set a new
// WEBHOOK_SECRET_KEY; existing secrets keep decrypting with the previous key
// and new/rotated secrets use the current one.

const DEV_WEBHOOK_SECRET_KEY = 'dev-only-webhook-secret-key-change-me-00000000';

const deriveKey = (material: string): Buffer => createHash('sha256').update(`webhook-secret:${material}`).digest();
const idOf = (key: Buffer): string => createHash('sha256').update(key).digest('hex').slice(0, 8);

export interface SecretKeyRing {
  current: { id: string; key: Buffer };
  others: Array<{ id: string; key: Buffer }>;
}

export const makeKeyRing = (current: string, previous: string | undefined): SecretKeyRing => {
  const cur = deriveKey(current);
  const others = previous ? [{ id: idOf(deriveKey(previous)), key: deriveKey(previous) }] : [];
  return { current: { id: idOf(cur), key: cur }, others };
};

const defaultRing = makeKeyRing(
  env.WEBHOOK_SECRET_KEY ?? DEV_WEBHOOK_SECRET_KEY,
  env.WEBHOOK_SECRET_KEY_PREVIOUS,
);

export const CURRENT_SECRET_KEY_ID = defaultRing.current.id;

export const generateSecret = (): string => `whsec_${randomBytes(32).toString('base64url')}`;

const gcmEncrypt = (key: Buffer, secret: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ct].map((b) => b.toString('base64')).join('.');
};

const gcmDecrypt = (key: Buffer, body: string): string => {
  const [iv, tag, ct] = body.split('.').map((p) => Buffer.from(p, 'base64'));
  if (!iv || !tag || !ct) throw new Error('Malformed webhook secret');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
};

export const encryptSecretWith = (ring: SecretKeyRing, secret: string): string =>
  `k1:${ring.current.id}:${gcmEncrypt(ring.current.key, secret)}`;

export const decryptSecretWith = (ring: SecretKeyRing, enc: string): string => {
  const m = /^k1:([0-9a-f]{8}):(.+)$/.exec(enc);
  if (!m) throw new Error('Malformed webhook secret');
  const [, kid, body] = m;
  const entry = [ring.current, ...ring.others].find((k) => k.id === kid);
  if (!entry) throw new Error(`Webhook secret encrypted with unknown key ${kid} (set WEBHOOK_SECRET_KEY_PREVIOUS?)`);
  return gcmDecrypt(entry.key, body!);
};

/** Key id a stored secret was encrypted with. */
export const secretKeyIdOf = (enc: string): string => /^k1:([0-9a-f]{8}):/.exec(enc)?.[1] ?? 'unknown';
export const needsReencrypt = (enc: string, ring: SecretKeyRing = defaultRing): boolean => secretKeyIdOf(enc) !== ring.current.id;

export const encryptSecret = (secret: string): string => encryptSecretWith(defaultRing, secret);
export const decryptSecret = (enc: string): string => decryptSecretWith(defaultRing, enc);

/** Hex HMAC-SHA256 over `${timestamp}.${body}`. */
export const computeSignature = (secret: string, timestamp: number | string, body: string): string =>
  createHmac('sha256', secret).update(`${timestamp}.`).update(body, 'utf8').digest('hex');

/** Headers for one delivery attempt. */
export const buildSignedHeaders = (args: {
  secret: string;
  eventId: string;
  event: string;
  body: string;
  timestamp?: number;
}): Record<string, string> => {
  const ts = args.timestamp ?? Math.floor(Date.now() / 1000);
  return {
    'content-type': 'application/json',
    'user-agent': 'Webhooks/1.0',
    [HEADERS.ID]: args.eventId,
    [HEADERS.EVENT]: args.event,
    [HEADERS.TIMESTAMP]: String(ts),
    [HEADERS.SIGNATURE]: `sha256=${computeSignature(args.secret, ts, args.body)}`,
  };
};

/** Reference verifier (used by tests; mirrors what receivers should do). */
export const verifySignature = (
  secret: string,
  headers: Record<string, string>,
  body: string,
  { toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000) } = {},
): boolean => {
  const ts = Number(headers[HEADERS.TIMESTAMP]);
  const sig = (headers[HEADERS.SIGNATURE] ?? '').replace(/^sha256=/, '');
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > toleranceSec) return false;
  const expected = computeSignature(secret, ts, body);
  if (expected.length !== sig.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(sig, 'hex'));
  } catch {
    return false; // non-hex input
  }
};
