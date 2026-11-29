/**
 * Shareable, signed, expiring preview of a bot's DRAFT (feedback before
 * publishing). Public router mounted at /api/chatbot-preview.
 *
 * Token: `${botId}.${expiresAtSec}.${hmac}` over "bot-preview:<id>:<exp>".
 * Preview runs are simulations: nothing is stored, sent or billed. API-call
 * nodes DO run through the same guarded fetchJson as live (https only, SSRF
 * guard, timeout, size cap) but WITHOUT the owner's secrets: `{{secret.*}}`
 * renders empty, because a stranger could otherwise steer a templated URL to
 * their own server and receive the secret headers.
 */
import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { asyncHandler, ok, parse } from '../../core/http/handler.js';
import { Errors } from '../../core/http/errors.js';
import { hmacHex, safeEqual } from '../../utils/signature.util.js';
import { definitionSchema } from './definition.schema.js';
import { isWithinBusinessHours, runTurn } from './engine/engine.js';
import { Bot } from './models/bot.model.js';
import { systemVars } from './bot.service.js';
import { fetchJson } from './bot.http.js';

const sign = (id: string, exp: number) => hmacHex(`bot-preview:${id}:${exp}`).slice(0, 32);

export const createPreviewToken = (botId: string, hours: number) => {
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(1, hours), 24 * 7) * 3600;
  return { token: `${botId}.${exp}.${sign(botId, exp)}`, expiresAt: new Date(exp * 1000) };
};

const verify = (token: unknown): string => {
  const [id, expRaw, sig] = String(token ?? '').split('.');
  const exp = Number(expRaw);
  if (!id || !sig || !mongoose.isValidObjectId(id) || !Number.isFinite(exp)) throw Errors.notFound('Preview');
  if (!safeEqual(sig, sign(id, exp)) || exp * 1000 < Date.now()) throw Errors.notFound('Preview');
  return id;
};

const stateSchema = z.object({
  flowId: z.string().max(40).nullable(),
  nodeId: z.string().max(40).nullable(),
  awaiting: z.boolean(),
  retries: z.number().int().min(-1).max(10),
  vars: z.record(z.string().max(60), z.string().max(1000)),
  misses: z.number().int().min(0).max(10).optional(),
  lastFallback: z.number().int().min(0).max(1).optional(),
});
const body = z.object({ input: z.string().max(1000).default(''), state: stateSchema.nullable().optional(), firstContact: z.boolean().default(false) });

const router = Router();
router.get('/:token', asyncHandler(async (req: Request, res: Response) => {
  const bot = await Bot.findById(verify(req.params.token)).select('name avatarUrl description').lean();
  if (!bot) throw Errors.notFound('Preview');
  ok(res, { bot: { name: bot.name, avatarUrl: bot.avatarUrl, description: bot.description } });
}));
router.post('/:token/test', asyncHandler(async (req: Request, res: Response) => {
  const b = parse(body, req.body ?? {});
  const bot = await Bot.findById(verify(req.params.token)).select('name draft').lean();
  if (!bot) throw Errors.notFound('Preview');
  const def = definitionSchema.parse(bot.draft);
  ok(res, await runTurn(def, b.state ?? null, b.input, {
    firstContact: b.firstContact,
    inSession: b.firstContact || (!!b.state && (b.state.awaiting || (b.state.misses ?? 0) > 0)),
    inHours: isWithinBusinessHours(def.settings.businessHours),
    system: systemVars({ userName: 'Guest', email: '', conversationId: 'preview', botName: bot.name }),
    secrets: {},
    fetchJson,
  }));
}));

export default router;
