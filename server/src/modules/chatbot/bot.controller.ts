import type { Request, Response } from 'express';
import { z } from 'zod';
import ApiError from '../../core/http/ApiError.js';
import { actorOf, asyncHandler, ok, parse } from '../../core/http/handler.js';
import { TEMPLATE_GALLERY, TEMPLATE_KEYS } from './bot.templates.js';
import * as svc from './bot.service.js';
import { createPreviewToken } from './bot.preview.js';
import { parseFaq } from './engine/faq.js';
import * as handoff from './bot.handoff.js';
import { listAgents, listAvailableBots, startBotConversation } from './bot.conversations.js';
import { Bot, BotVersion } from './models/bot.model.js';
import { isWithinBusinessHours } from './engine/engine.js';
import { generateFlowFromDescription } from './bot.ai.js';
import { definitionSchema } from './definition.schema.js';
import { validateDefinition } from './engine/validate.js';
import { BOT_STATUSES } from './models/bot.model.js';

const listQuery = z.object({
  q: z.string().max(60).optional(),
  status: z.enum(BOT_STATUSES).optional(),
  ownerId: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});
const createBody = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(300).optional(),
  template: z.enum(TEMPLATE_KEYS).optional(),
});
const profileBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    description: z.string().max(300),
    avatarUrl: z.union([z.string().url().max(1000), z.literal('')]),
    language: z.string().min(2).max(10),
    channels: z.object({ inApp: z.boolean(), widget: z.boolean(), api: z.boolean() }).partial(),
  })
  .partial()
  .strict();
const draftBody = z.object({ definition: definitionSchema, revision: z.number().int().min(0) });
const runStateSchema = z.object({
  flowId: z.string().max(40).nullable(),
  nodeId: z.string().max(40).nullable(),
  awaiting: z.boolean(),
  retries: z.number().int().min(-1).max(10),
  vars: z.record(z.string().max(60), z.string().max(1000)),
  misses: z.number().int().min(0).max(10).optional(),
  lastFallback: z.number().int().min(0).max(1).optional(),
});
const testBody = z.object({
  source: z.enum(['draft', 'live']).default('draft'),
  input: z.string().max(1000).default(''),
  state: runStateSchema.nullable().optional(),
  firstContact: z.boolean().default(false),
});
const secretBody = z.object({ value: z.string().min(1).max(2000) });
const secretName = z.string().regex(/^[A-Z][A-Z0-9_]{0,39}$/, 'Use UPPER_SNAKE_CASE');

const bot = (req: Request) => svc.loadBot(actorOf(req), req.params.id);

export const templates = asyncHandler(async (_req, res) => ok(res, { templates: TEMPLATE_GALLERY }));

export const list = asyncHandler(async (req: Request, res: Response) => {
  ok(res, await svc.listBots(actorOf(req), parse(listQuery, req.query)));
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const created = await svc.createBot(actorOf(req), parse(createBody, req.body ?? {}));
  ok(res, { bot: svc.serializeBot(created) }, 201);
});

export const get = asyncHandler(async (req: Request, res: Response) => {
  const b = await bot(req);
  const def = definitionSchema.safeParse(b.draft);
  ok(res, { bot: svc.serializeBot(b), draft: b.draft, issues: def.success ? validateDefinition(def.data) : [] });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const body = parse(profileBody, req.body ?? {});
  ok(res, { bot: svc.serializeBot(await svc.updateProfile(await bot(req), body)) });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await svc.deleteBot(await bot(req));
  ok(res, { deleted: true });
});

export const duplicate = asyncHandler(async (req: Request, res: Response) => {
  ok(res, { bot: svc.serializeBot(await svc.duplicateBot(actorOf(req), await bot(req))) }, 201);
});

export const saveDraft = asyncHandler(async (req: Request, res: Response) => {
  const body = parse(draftBody, req.body ?? {});
  ok(res, await svc.saveDraft(await bot(req), body.definition, body.revision));
});

export const validate = asyncHandler(async (req: Request, res: Response) => {
  const b = await bot(req);
  ok(res, { issues: validateDefinition(definitionSchema.parse(b.draft)) });
});

export const publish = asyncHandler(async (req: Request, res: Response) => {
  const { note } = parse(z.object({ note: z.string().max(200).optional() }), req.body ?? {});
  try {
    const b = await bot(req);
    const result = await svc.publish(actorOf(req), b, note ?? '');
    ok(res, { ...result, bot: svc.serializeBot(b) });
  } catch (err) {
    if (err instanceof svc.ValidationFailed) throw new ApiError(422, err.message, 'VALIDATION_FAILED', { issues: err.issues });
    throw err;
  }
});

export const versions = asyncHandler(async (req: Request, res: Response) => {
  ok(res, { versions: await svc.listVersions(await bot(req)) });
});

export const rollback = asyncHandler(async (req: Request, res: Response) => {
  const version = parse(z.coerce.number().int().min(1), req.params.version);
  const { restoreDraft } = parse(z.object({ restoreDraft: z.boolean().default(false) }), req.body ?? {});
  const b = await svc.rollback(await bot(req), version, restoreDraft);
  ok(res, { bot: svc.serializeBot(b), draft: b.draft });
});

export const pause = asyncHandler(async (req: Request, res: Response) => {
  ok(res, { bot: svc.serializeBot(await svc.setPaused(await bot(req), true)) });
});
export const resume = asyncHandler(async (req: Request, res: Response) => {
  ok(res, { bot: svc.serializeBot(await svc.setPaused(await bot(req), false)) });
});

export const test = asyncHandler(async (req: Request, res: Response) => {
  const body = parse(testBody, req.body ?? {});
  ok(res, await svc.testRun(actorOf(req), await bot(req), body));
});

export const analytics = asyncHandler(async (req: Request, res: Response) => {
  const { days } = parse(z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }), req.query);
  ok(res, await svc.analytics(await bot(req), days));
});

export const putSecret = asyncHandler(async (req: Request, res: Response) => {
  const name = parse(secretName, req.params.name);
  const { value } = parse(secretBody, req.body ?? {});
  ok(res, { bot: svc.serializeBot(await svc.setSecret(await bot(req), name, value)) });
});
export const deleteSecret = asyncHandler(async (req: Request, res: Response) => {
  const name = parse(secretName, req.params.name);
  ok(res, { bot: svc.serializeBot(await svc.deleteSecret(await bot(req), name)) });
});

// ── Insights / FAQ / preview / takeover / AI hook ────────────────────────────

const daysQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

export const insights = asyncHandler(async (req: Request, res: Response) => {
  ok(res, await svc.insights(await bot(req), parse(daysQuery, req.query).days));
});

const faqEntry = z.object({
  question: z.string().trim().min(1).max(200),
  answer: z.string().trim().min(1).max(2000),
  keywords: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
});
export const faqParse = asyncHandler(async (req: Request, res: Response) => {
  await bot(req);
  const { text } = parse(z.object({ text: z.string().min(1).max(200_000) }), req.body ?? {});
  ok(res, parseFaq(text));
});
export const faqApply = asyncHandler(async (req: Request, res: Response) => {
  const body = parse(z.object({ entries: z.array(faqEntry).min(1).max(200), revision: z.number().int().min(0) }), req.body ?? {});
  ok(res, await svc.importFaq(await bot(req), body.entries, body.revision));
});

export const previewLink = asyncHandler(async (req: Request, res: Response) => {
  const b = await bot(req);
  const { hours } = parse(z.object({ hours: z.number().int().min(1).max(168).default(72) }), req.body ?? {});
  ok(res, createPreviewToken(String(b._id), hours), 201);
});

// Conversation control (bot ↔ live agent) — see bot.handoff.ts
const convId = (req: Request) => String(req.params.conversationId);
/** Control payload with `canManage` computed for the caller. */
const ctl = async (req: Request, b: Parameters<typeof handoff.toControl>[0] | Promise<Parameters<typeof handoff.toControl>[0]>) => {
  const binding = await b;
  return handoff.toControl(binding, await handoff.isConversationStaff(actorOf(req), binding));
};
export const startConversation = asyncHandler(async (req: Request, res: Response) => {
  const r = await startBotConversation(actorOf(req) as Parameters<typeof startBotConversation>[0], String(req.params.id));
  ok(res, r, r.created ? 201 : 200);
});
export const available = asyncHandler(async (req: Request, res: Response) => {
  const { q } = parse(z.object({ q: z.string().max(60).default('') }), req.query);
  ok(res, { items: await listAvailableBots(actorOf(req) as Parameters<typeof listAvailableBots>[0], q) });
});
export const agents = asyncHandler(async (req: Request, res: Response) => {
  const b = await bot(req);
  const { q } = parse(z.object({ q: z.string().max(40).default('') }), req.query);
  ok(res, { items: await listAgents({ ownerId: b.ownerId }, q) });
});
export const getControl = asyncHandler(async (req: Request, res: Response) => {
  ok(res, await ctl(req, await handoff.loadBindingFor(actorOf(req), convId(req), 'any')));
});
export const requestHuman = asyncHandler(async (req: Request, res: Response) => {
  const b = await handoff.loadBindingFor(actorOf(req), convId(req), 'participant');
  const actor = actorOf(req);
  const bot = await Bot.findById(b.botId).select('name liveVersion').lean();
  const v = bot?.liveVersion ? await BotVersion.findOne({ botId: b.botId, version: bot.liveVersion }).select('definition.settings').lean() : null;
  const bh = v?.definition.settings.businessHours;
  const offline = !!bh && !isWithinBusinessHours(bh);
  const next = await handoff.requestHuman(convId(req), offline ? { ticket: { requesterId: String(actor._id), requesterName: actor.name ?? 'User', lastMessage: '', details: {}, botName: bot?.name ?? 'Bot' } } : {});
  if (offline && bh) await handoff.postSystemMessage(convId(req), bh.offlineMessage);
  ok(res, await ctl(req, next));
});
export const backToBot = asyncHandler(async (req: Request, res: Response) => {
  await handoff.loadBindingFor(actorOf(req), convId(req), 'any');
  ok(res, await ctl(req, await handoff.backToBot(convId(req))));
});
export const takeOver = asyncHandler(async (req: Request, res: Response) => {
  ok(res, await ctl(req, await handoff.takeOver(actorOf(req), convId(req))));
});
export const handBack = asyncHandler(async (req: Request, res: Response) => {
  ok(res, await ctl(req, await handoff.handBack(actorOf(req), convId(req))));
});
export const assign = asyncHandler(async (req: Request, res: Response) => {
  const { userId } = parse(z.object({ userId: z.string().max(40) }), req.body ?? {});
  ok(res, await ctl(req, await handoff.assign(actorOf(req), convId(req), userId)));
});
export const handoffs = asyncHandler(async (req: Request, res: Response) => {
  const { status } = parse(z.object({ status: z.enum(['waiting', 'live']).default('waiting') }), req.query);
  ok(res, { items: await handoff.listHandoffs(actorOf(req), status) });
});
export const listBindings = asyncHandler(async (req: Request, res: Response) => {
  ok(res, { items: await svc.listBindings(await bot(req)) });
});
export const bind = asyncHandler(async (req: Request, res: Response) => {
  const b = await bot(req);
  const { conversationId } = parse(z.object({ conversationId: z.string().max(40) }), req.body ?? {});
  const r = await handoff.bindConversation(actorOf(req), b._id, b.ownerId, conversationId);
  ok(res, { conversationId: r._id, scope: r.scope, control: r.control }, 201);
});
export const unbind = asyncHandler(async (req: Request, res: Response) => {
  const b = await bot(req);
  await handoff.unbindConversation(b._id, String(req.params.conversationId));
  ok(res, { deleted: true });
});

export const aiDraft = asyncHandler(async (req: Request, res: Response) => {
  await bot(req);
  const { description } = parse(z.object({ description: z.string().min(1).max(2000) }), req.body ?? {});
  ok(res, await generateFlowFromDescription(description));
});
