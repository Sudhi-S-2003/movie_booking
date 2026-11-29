/**
 * Bot management: CRUD, draft autosave, publish/rollback, pause/resume,
 * test-run (simulation, no billing / no sends), analytics and API secrets.
 */
import mongoose, { type HydratedDocument } from 'mongoose';
import { Errors } from '../../core/http/errors.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';
import { encryptSecret, decryptSecret } from '../webhooks/webhook.signer.js';
import { canManageOwner, loadBot, type Actor } from './bot.access.js';
import { buildTemplate, type TemplateKey } from './bot.templates.js';
import { fetchJson } from './bot.http.js';
import { definitionSchema, type BotDefinition } from './definition.schema.js';
import { runTurn, isWithinBusinessHours, type RunState } from './engine/engine.js';
import { hasErrors, validateDefinition, type Issue } from './engine/validate.js';
import { Bot, BotBinding, BotSession, BotUnmatched, BotVersion, CHANNELS, type Channel, type IBot } from './models/bot.model.js';
import { invalidateBinding, invalidateBotCache } from './bot.cache.js';
import { applyFaq, type FaqEntry } from './engine/faq.js';

type BotDoc = HydratedDocument<IBot>;

export const serializeBot = (bot: BotDoc | (IBot & { _id: unknown })) => ({
  id: String(bot._id),
  ownerId: String(bot.ownerId),
  name: bot.name,
  description: bot.description,
  avatarUrl: bot.avatarUrl,
  language: bot.language,
  status: bot.status,
  channels: { inApp: !!bot.channels?.inApp, widget: !!bot.channels?.widget, api: !!bot.channels?.api },
  liveVersion: bot.liveVersion,
  draftRevision: bot.draftRevision,
  secrets: (bot.secrets ?? []).map((s) => ({ name: s.name, hint: s.hint })),
  createdAt: bot.createdAt,
  updatedAt: bot.updatedAt,
});

const summary = (bot: IBot & { _id: unknown }) => {
  const def = bot.draft;
  return {
    ...serializeBot(bot),
    flowCount: def?.flows?.length ?? 0,
    triggerCount: def?.triggers?.length ?? 0,
  };
};

// ── CRUD ─────────────────────────────────────────────────────────────────────

export const listBots = async (
  actor: Actor,
  q: { q?: string | undefined; status?: string | undefined; ownerId?: string | undefined; page: number; limit: number },
) => {
  if (q.ownerId && !mongoose.isValidObjectId(q.ownerId)) throw Errors.badRequest('Invalid ownerId');
  const ownerId = q.ownerId ?? String(actor._id);
  if (!(await canManageOwner(actor, ownerId))) throw Errors.notFound('Owner');
  const filter: Record<string, unknown> = { ownerId };
  if (q.status) filter.status = q.status;
  if (q.q) filter.name = { $regex: escapeRegex(q.q.slice(0, 60)), $options: 'i' };
  const [total, rows] = await Promise.all([
    Bot.countDocuments(filter),
    Bot.find(filter).sort({ updatedAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
  ]);
  return { items: rows.map((b) => summary(b as IBot & { _id: unknown })), total, page: q.page, pages: Math.max(1, Math.ceil(total / q.limit)) };
};

export const createBot = async (actor: Actor, input: { name: string; description?: string | undefined; template?: TemplateKey | undefined }) => {
  const bot = await Bot.create({
    ownerId: actor._id,
    name: input.name,
    description: input.description ?? '',
    draft: buildTemplate(input.template ?? 'blank'),
  });
  return bot;
};

export const updateProfile = async (
  bot: BotDoc,
  patch: { name?: string | undefined; description?: string | undefined; avatarUrl?: string | undefined; language?: string | undefined; channels?: Partial<Record<Channel, boolean | undefined>> | undefined },
) => {
  if (patch.name !== undefined) bot.name = patch.name;
  if (patch.description !== undefined) bot.description = patch.description;
  if (patch.avatarUrl !== undefined) bot.avatarUrl = patch.avatarUrl;
  if (patch.language !== undefined) bot.language = patch.language;
  if (patch.channels) {
    const next = { ...bot.channels } as Record<Channel, boolean>;
    for (const c of CHANNELS) { const v = patch.channels[c]; if (v !== undefined) next[c] = v; }
    if (bot.status === 'live') await assertChannelsFree(bot, next);
    bot.channels = next;
    bot.markModified('channels');
  }
  await bot.save();
  invalidateBotCache(bot.ownerId);
  return bot;
};

export const deleteBot = async (bot: BotDoc) => {
  const bound = await BotBinding.find({ botId: bot._id }).select('_id').lean();
  await Promise.all([
    bot.deleteOne(),
    BotVersion.deleteMany({ botId: bot._id }),
    BotSession.deleteMany({ botId: bot._id }),
    BotBinding.deleteMany({ botId: bot._id }),
    BotUnmatched.deleteMany({ botId: bot._id }),
  ]);
  invalidateBotCache(bot.ownerId);
  for (const b of bound) invalidateBinding(String(b._id));
};

export const duplicateBot = async (actor: Actor, bot: BotDoc) =>
  Bot.create({
    ownerId: bot.ownerId,
    name: `${bot.name} (copy)`.slice(0, 60),
    description: bot.description,
    avatarUrl: bot.avatarUrl,
    language: bot.language,
    channels: bot.channels,
    draft: bot.draft,
    secrets: String(actor._id) === String(bot.ownerId) ? bot.secrets : [],
  });

// ── Draft / publish / versions ───────────────────────────────────────────────

export const saveDraft = async (bot: BotDoc, definition: BotDefinition, revision: number) => {
  // Optimistic concurrency: the write only lands on the revision the editor loaded.
  const updated = await Bot.findOneAndUpdate(
    { _id: bot._id, draftRevision: revision },
    { $set: { draft: definition }, $inc: { draftRevision: 1 } },
    { new: true },
  );
  if (!updated) throw Errors.conflict('This bot was changed in another tab. Reload to get the latest draft.');
  return { revision: updated.draftRevision, issues: validateDefinition(definition), updatedAt: updated.updatedAt };
};

/** 409 when another live bot of the same owner already serves one of `channels`. */
export const assertChannelsFree = async (bot: Pick<IBot, 'ownerId'> & { _id: unknown }, channels: Record<Channel, boolean>) => {
  const wanted = CHANNELS.filter((c) => channels[c]);
  if (!wanted.length) return;
  const clash = await Bot.findOne({
    ownerId: bot.ownerId,
    _id: { $ne: bot._id },
    status: 'live',
    $or: wanted.map((c) => ({ [`channels.${c}`]: true })),
  }).lean();
  if (clash) {
    const names: Record<Channel, string> = { inApp: 'in-app chat', widget: 'the website widget', api: 'the API' };
    const c = wanted.find((w) => clash.channels?.[w]) ?? 'inApp';
    throw Errors.conflict(`"${clash.name}" is already live on ${names[c]}. Pause it or turn that channel off first.`);
  }
};

export class ValidationFailed extends Error {
  constructor(public issues: Issue[]) { super('Fix the errors before publishing'); }
}

export const publish = async (actor: Actor, bot: BotDoc, note = '') => {
  const def = definitionSchema.parse(bot.draft);
  const issues = validateDefinition(def);
  if (hasErrors(issues)) throw new ValidationFailed(issues);
  await assertChannelsFree(bot, bot.channels);
  const last = await BotVersion.findOne({ botId: bot._id }).sort({ version: -1 }).select('version').lean();
  const version = (last?.version ?? 0) + 1;
  await BotVersion.create({ botId: bot._id, version, definition: def, note, publishedBy: actor._id });
  bot.liveVersion = version;
  bot.status = 'live';
  await bot.save();
  invalidateBotCache(bot.ownerId);
  return { version, issues };
};

export const listVersions = async (bot: BotDoc) =>
  (await BotVersion.find({ botId: bot._id }).sort({ version: -1 }).select('version note publishedBy publishedAt').limit(100).lean()).map((v) => ({
    version: v.version,
    note: v.note,
    publishedBy: String(v.publishedBy),
    publishedAt: v.publishedAt,
    live: v.version === bot.liveVersion,
  }));

export const rollback = async (bot: BotDoc, version: number, restoreDraft: boolean) => {
  const v = await BotVersion.findOne({ botId: bot._id, version }).lean();
  if (!v) throw Errors.notFound('Version');
  // Going (or staying) live must not clash with another live bot's channels; a paused bot stays paused.
  if (bot.status !== 'paused') await assertChannelsFree(bot, bot.channels);
  bot.liveVersion = version;
  if (bot.status === 'draft') bot.status = 'live';
  if (restoreDraft) {
    bot.draft = v.definition;
    bot.draftRevision += 1;
    bot.markModified('draft');
  }
  await bot.save();
  invalidateBotCache(bot.ownerId);
  return bot;
};

export const setPaused = async (bot: BotDoc, paused: boolean) => {
  if (paused) bot.status = bot.liveVersion ? 'paused' : 'draft';
  else {
    if (!bot.liveVersion) throw Errors.conflict('Publish the bot before turning it on');
    await assertChannelsFree(bot, bot.channels);
    bot.status = 'live';
  }
  await bot.save();
  invalidateBotCache(bot.ownerId);
  return bot;
};

// ── Secrets (API node headers) ───────────────────────────────────────────────

export const setSecret = async (bot: BotDoc, name: string, value: string) => {
  const entry = { name, valueEnc: encryptSecret(value), hint: value.slice(-4) };
  bot.secrets = [...bot.secrets.filter((s) => s.name !== name), entry].slice(-20);
  await bot.save();
  invalidateBotCache(bot.ownerId);
  return bot;
};
export const deleteSecret = async (bot: BotDoc, name: string) => {
  bot.secrets = bot.secrets.filter((s) => s.name !== name);
  await bot.save();
  invalidateBotCache(bot.ownerId);
  return bot;
};
export const decryptSecrets = (bot: Pick<IBot, 'secrets'>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const s of bot.secrets ?? []) {
    try { out[s.name] = decryptSecret(s.valueEnc); } catch { /* rotated key: skip */ }
  }
  return out;
};

// ── Test run (simulation) ────────────────────────────────────────────────────

export const testRun = async (
  actor: Actor,
  bot: BotDoc,
  input: { source: 'draft' | 'live'; input: string; state?: RunState | null | undefined; firstContact: boolean },
) => {
  let def: BotDefinition;
  if (input.source === 'live') {
    if (!bot.liveVersion) throw Errors.conflict('This bot has not been published yet');
    const v = await BotVersion.findOne({ botId: bot._id, version: bot.liveVersion }).lean();
    if (!v) throw Errors.notFound('Version');
    def = v.definition;
  } else {
    def = definitionSchema.parse(bot.draft);
  }
  const result = await runTurn(def, input.state ?? null, input.input, {
    firstContact: input.firstContact,
    inSession: input.firstContact || (!!input.state && (input.state.awaiting || (input.state.misses ?? 0) > 0)),
    inHours: isWithinBusinessHours(def.settings.businessHours),
    system: systemVars({ userName: actor.name ?? 'You', email: actor.email ?? '', conversationId: 'test', botName: bot.name }),
    secrets: decryptSecrets(bot),
    fetchJson,
  });
  // Nothing is persisted, sent or billed — the editor keeps the state.
  return result;
};

export const systemVars = (p: { userName: string; email: string; conversationId: string; botName: string }, now = new Date()) => ({
  'user.name': p.userName,
  'user.email': p.email,
  'conversation.id': p.conversationId,
  'bot.name': p.botName,
  'time.now': now.toISOString().slice(11, 16),
  'date.today': now.toISOString().slice(0, 10),
});

// ── Analytics ────────────────────────────────────────────────────────────────

export const analytics = async (bot: BotDoc, days: number) => {
  const since = new Date(Date.now() - days * 86_400_000);
  const now = new Date();
  const match = { botId: bot._id, createdAt: { $gte: since } };
  const effStatus = {
    $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $lt: ['$expiresAt', now] }] }, 'dropped', '$status'],
  };
  const [byStatus, triggers, dropoff, daily, conversations] = await Promise.all([
    BotSession.aggregate([{ $match: match }, { $group: { _id: effStatus, n: { $sum: 1 }, replies: { $sum: '$replies' } } }]),
    BotSession.aggregate([{ $match: match }, { $group: { _id: '$triggerId', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 10 }]),
    BotSession.aggregate([
      { $match: match },
      { $addFields: { eff: effStatus } },
      { $match: { eff: 'dropped' } },
      { $group: { _id: { flowId: '$lastFlowId', nodeId: '$lastNodeId' }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 10 },
    ]),
    BotSession.aggregate([
      { $match: match },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    BotSession.distinct('conversationKey', match),
  ]);
  const count = (s: string) => byStatus.find((b) => b._id === s)?.n ?? 0;
  const total = byStatus.reduce((a, b) => a + b.n, 0);
  const finished = count('completed') + count('handoff');
  return {
    days,
    runs: total,
    conversations: conversations.length,
    replies: byStatus.reduce((a, b) => a + (b.replies ?? 0), 0),
    completed: count('completed'),
    handoffs: count('handoff'),
    dropped: count('dropped'),
    active: count('active'),
    completionRate: total ? Math.round((finished / total) * 1000) / 10 : 0,
    topTriggers: triggers.map((t) => ({ triggerId: t._id as string, count: t.n as number })),
    dropoff: dropoff.map((d) => ({ flowId: d._id.flowId as string | null, nodeId: d._id.nodeId as string | null, count: d.n as number })),
    daily: daily.map((d) => ({ date: d._id as string, runs: d.n as number })),
  };
};

// ── Insights (plain-language tips from the data) ─────────────────────────────

export interface Insight { level: 'tip' | 'warning' | 'good'; text: string; action?: { kind: 'create_answer'; text: string } | { kind: 'open_node'; flowId: string; nodeId: string } }

const nodeLabel = (def: BotDefinition, flowId: string | null, nodeId: string | null): string => {
  const n = def.flows.find((f) => f.id === flowId)?.nodes.find((x) => x.id === nodeId);
  if (!n) return 'a deleted step';
  const t = 'text' in n.data && typeof n.data.text === 'string' ? n.data.text : n.type;
  return `“${t.slice(0, 40)}${t.length > 40 ? '…' : ''}”`;
};

export const unmatchedTop = async (bot: BotDoc, days: number, limit = 20) => {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await BotUnmatched.aggregate([
    { $match: { botId: bot._id, createdAt: { $gte: since } } },
    { $group: { _id: { $toLower: { $trim: { input: '$text' } } }, n: { $sum: 1 }, last: { $max: '$createdAt' } } },
    { $sort: { n: -1, last: -1 } },
    { $limit: limit },
  ]);
  return rows.map((r) => ({ text: r._id as string, count: r.n as number, lastAt: r.last as Date }));
};

export const insights = async (bot: BotDoc, days: number) => {
  const [a, unmatched] = await Promise.all([analytics(bot, days), unmatchedTop(bot, days, 5)]);
  const def = definitionSchema.safeParse(bot.draft).success ? (bot.draft as BotDefinition) : null;
  const out: Insight[] = [];
  if (!a.runs) {
    out.push({ level: 'tip', text: bot.status === 'live' ? 'No conversations yet. Share the chat link or try the bot in the test chat.' : 'Publish the bot to start collecting insights.' });
    return { analytics: a, unmatched, insights: out };
  }
  const top = a.dropoff[0];
  if (top && def && a.runs >= 5) {
    const pct = Math.round((top.count / a.runs) * 100);
    if (pct >= 20) {
      const n = def.flows.find((f) => f.id === top.flowId)?.nodes.find((x) => x.id === top.nodeId);
      const hint = n?.type === 'question' ? ' — try making it optional or asking it later' : n?.type === 'buttons' ? ' — try clearer or fewer options' : ' — try shortening this step';
      out.push({ level: 'warning', text: `${pct}% of people leave at ${nodeLabel(def, top.flowId, top.nodeId)}${hint}.`, ...(top.flowId && top.nodeId ? { action: { kind: 'open_node' as const, flowId: top.flowId, nodeId: top.nodeId } } : {}) });
    }
  }
  for (const u of unmatched.filter((x) => x.count >= 2).slice(0, 3))
    out.push({ level: 'tip', text: `“${u.text.slice(0, 60)}” was asked ${u.count} times with no answer — add one.`, action: { kind: 'create_answer', text: u.text } });
  if (a.runs >= 10 && a.handoffs / a.runs > 0.4) out.push({ level: 'tip', text: `${Math.round((a.handoffs / a.runs) * 100)}% of conversations end with a hand-off. Answering the most common questions directly would save your team time.` });
  if (a.completionRate >= 70) out.push({ level: 'good', text: `${a.completionRate}% of conversations finish successfully — nice work.` });
  return { analytics: a, unmatched, insights: out };
};

// ── FAQ import ───────────────────────────────────────────────────────────────

export const importFaq = async (bot: BotDoc, entries: FaqEntry[], revision: number) => {
  const def = applyFaq(definitionSchema.parse(bot.draft), entries);
  return saveDraft(bot, definitionSchema.parse(def), revision).then((r) => ({ ...r, draft: def }));
};

// ── Bindings ────────────────────────────────────────────────────────────────

export const listBindings = async (bot: BotDoc) =>
  (await BotBinding.find({ botId: bot._id }).sort({ createdAt: -1 }).limit(200).lean()).map((b) => ({ conversationId: b._id, scope: b.scope, control: b.control, createdAt: b.createdAt }));

export { loadBot };
