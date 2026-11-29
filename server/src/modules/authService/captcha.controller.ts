import { z } from 'zod';
import { asyncHandler, parse, ok } from '../../core/http/handler.js';
import { Errors } from '../../core/http/errors.js';
import { generateCaptcha, createCaptchaToken, verifyCaptcha } from '../auth/captcha.js';
import { meterOrReject } from '../billing/meter.js';
import { SERVICE_KEYS } from '../catalog/catalog.registry.js';

/**
 * Captcha as a standalone service for external sites (Authentication
 * service, API-key auth, category "auth").
 *
 *  1. Your server requests a challenge and shows `image` to the visitor.
 *  2. Your server sends the visitor's answer to /verify.
 * Challenges are single-use, expire in 3 minutes, and are bound to the key
 * owner that created them. Each verification is billed (1 unit).
 */

const createSchema = z.object({
  style: z.enum(['rotated', 'straight']).default('rotated'),
  format: z.enum(['png', 'webp', 'jpeg']).default('png'),
}).partial();

const verifySchema = z.object({
  challengeId: z.string().min(1).max(64),
  answer: z.string().min(1).max(12),
});

const CHALLENGE_TTL_MS = 3 * 60 * 1000;

export const createChallenge = asyncHandler(async (req, res) => {
  const owner = req.user;
  if (!owner) throw Errors.unauthorized();
  const opts = parse(createSchema, req.body ?? {});
  const { text, captchaImage } = await generateCaptcha({ style: opts.style ?? 'rotated', imageType: opts.format ?? 'png' });
  const challengeId = await createCaptchaToken(text, String(owner._id));
  ok(res, { challengeId, image: captchaImage, expiresAt: Date.now() + CHALLENGE_TTL_MS }, 201);
});

export const verifyChallenge = asyncHandler(async (req, res) => {
  const owner = req.user;
  if (!owner) throw Errors.unauthorized();
  const { challengeId, answer } = parse(verifySchema, req.body);
  const metered = await meterOrReject(res, {
    user: owner,
    serviceKey: SERVICE_KEYS.AUTH,
    units: 1,
    idempotencyKey: `captcha:verify:${challengeId}`,
    description: 'Captcha verification',
    source: { channel: 'api' },
  });
  if (!metered) return;
  // Single use: the challenge is consumed whether the answer is right or wrong.
  const success = await verifyCaptcha(answer, challengeId, String(owner._id));
  ok(res, { success });
});
