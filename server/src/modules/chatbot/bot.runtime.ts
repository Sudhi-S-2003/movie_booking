/**
 * Live runtime: invoked fire-and-forget from the chat post-send hook AFTER the
 * user's message is committed and fanned out — sending never waits on the bot.
 *
 * Scope: a bot ONLY replies in conversations explicitly bound to it
 * (BotBinding). Ordinary human↔human chats are never touched. API / widget
 * conversations auto-bind on first message when the owner's live bot serves
 * that channel (they are "started from the bot's channel").
 *
 * Hot path (target p95 < 150 ms excluding typing delays / API nodes):
 *   binding (scope + control)                    in-process cache (15 s TTL, invalidated on writes) → 1 indexed read on miss
 *   bot snapshot                                 in-process cache (10 s TTL, invalidated on bot writes)
 *   published definition + compiled trigger index  in-process LRU keyed by bot:version (immutable)
 *   per-conversation lease + per-message idempotency  2 tiny writes
 *   latest run of the conversation               1 indexed read {botId, conversationKey, createdAt}
 *   per reply: charge (billing txn) + message insert + fan-out
 *   session write                                1 write
 *   unmatched log                                buffered, bulk-inserted off the reply path
 */
import mongoose from 'mongoose';
import { Conversation } from '../chat/models/chat.model.js';
import { User } from '../../models/user.model.js';
import { chargeUsage } from '../billing/charge.service.js';
import { SERVICE_KEYS } from '../catalog/catalog.registry.js';
import { Lru, botByIdCache, invalidateBinding, liveBotCache, type LiveBot } from './bot.cache.js';
import { fetchJson } from './bot.http.js';
import { getBinding, markQueueNotice, requestHuman, backToBot, WAIT_TIMEOUT_MS, createHandoffTicket } from './bot.handoff.js';
import { closeInteractive, emitBotTyping, markReadByBot, sendBotMessage, type BotIdentity } from './bot.send.js';
import { decryptSecrets, systemVars } from './bot.service.js';
import type { BotDefinition } from './definition.schema.js';
import { compileTriggers, normalize } from './engine/match.js';
import { isWithinBusinessHours, runTurn, type Outcome } from './engine/engine.js';
import { Bot, BotBinding, BotInbox, BotLock, BotSession, BotUnmatched, BotVersion, type Channel, type IBotBinding, type SessionStatus } from './models/bot.model.js';

export interface IncomingMessage {
  conversationId: string;
  messageId: string;
  text: string;
  senderId: string | null;
  senderName: string;
  createdAt?: Date;
}

const DEBUG = process.env.CHATBOT_DEBUG === '1';
const BACK_TO_BOT_WORDS = new Set(['back to bot', 'back to the bot', 'talk to the bot', 'bot']);
const LEAVE_MESSAGE = 'Leave a message for the team';
const BACK_LABEL = 'Back to the bot';

// ── Caches ───────────────────────────────────────────────────────────────────

/** Published versions are immutable → cache forever (LRU-bounded). */
const versionCache = new Lru<BotDefinition>(500, Number.POSITIVE_INFINITY);
const ownerCache = new Lru<NonNullable<Awaited<ReturnType<typeof loadOwner>>>>(5000, 30_000);
export const clearRuntimeCaches = () => { versionCache.clear(); liveBotCache.clear(); botByIdCache.clear(); ownerCache.clear(); };

const loadOwner = (id: string) => User.findById(id);

const loadDefinition = async (botId: mongoose.Types.ObjectId, version: number): Promise<BotDefinition | null> => {
  const key = `${String(botId)}:${version}`;
  const hit = versionCache.get(key);
  if (hit) return hit;
  const v = await BotVersion.findOne({ botId, version }).lean();
  if (!v) return null;
  compileTriggers(v.definition.triggers); // warm the trigger index once per version
  versionCache.set(key, v.definition);
  return v.definition;
};

const snapshot = (bot: { _id: mongoose.Types.ObjectId; name: string; avatarUrl: string; liveVersion: number | null; secrets: { name: string; valueEnc: string; hint: string }[] }): LiveBot | null =>
  bot.liveVersion ? { id: bot._id, name: bot.name, avatarUrl: bot.avatarUrl, liveVersion: bot.liveVersion, secrets: decryptSecrets(bot) } : null;

const liveBotById = async (botId: mongoose.Types.ObjectId): Promise<LiveBot | null> => {
  const key = String(botId);
  const hit = botByIdCache.get(key);
  if (hit !== undefined) return hit;
  const bot = await Bot.findOne({ _id: botId, status: 'live' }).select('name avatarUrl liveVersion secrets').lean();
  const live = bot ? snapshot(bot) : null;
  botByIdCache.set(key, live);
  return live;
};

/** API / widget conversations: bind to the owner's live bot for that channel on first message. */
const autoBind = async (msg: IncomingMessage): Promise<IBotBinding | null> => {
  const conv = await Conversation.findById(msg.conversationId).select('type createdBy isActive').lean();
  if (!conv?.isActive || conv.type !== 'api' || !conv.createdBy) return null;
  const channel: Channel = msg.senderId ? 'api' : 'widget';
  const key = `${String(conv.createdBy)}:${channel}`;
  let live = liveBotCache.get(key);
  if (live === undefined) {
    const bot = await Bot.findOne({ ownerId: conv.createdBy, status: 'live', [`channels.${channel}`]: true }).select('name avatarUrl liveVersion secrets').lean();
    live = bot ? snapshot(bot) : null;
    liveBotCache.set(key, live);
  }
  if (!live) return null;
  const b = await BotBinding.findOneAndUpdate(
    { _id: msg.conversationId },
    { $setOnInsert: { botId: live.id, ownerId: conv.createdBy, scope: 'dedicated', control: 'bot', since: new Date() } },
    { upsert: true, new: true },
  ).lean<IBotBinding>();
  invalidateBinding(msg.conversationId);
  return b;
};

// ── Async logs (never on the reply path) ─────────────────────────────────────

let unmatchedBuf: { botId: mongoose.Types.ObjectId; text: string; conversationKey: string; createdAt: Date }[] = [];
let flushTimer: NodeJS.Timeout | null = null;
export const flushUnmatched = async () => {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  const batch = unmatchedBuf;
  unmatchedBuf = [];
  if (batch.length) await BotUnmatched.insertMany(batch, { ordered: false }).catch((e) => console.warn('[chatbot] unmatched log:', (e as Error).message));
};
const logUnmatched = (botId: mongoose.Types.ObjectId, text: string, conversationKey: string) => {
  unmatchedBuf.push({ botId, text: text.slice(0, 300), conversationKey, createdAt: new Date() });
  if (unmatchedBuf.length >= 200) void flushUnmatched();
  else if (!flushTimer) { flushTimer = setTimeout(() => void flushUnmatched(), 2000); flushTimer.unref?.(); }
};

// ── Concurrency ──────────────────────────────────────────────────────────────

// Same-process ordering per conversation…
const queues = new Map<string, Promise<void>>();
export const handleIncomingMessage = (msg: IncomingMessage): Promise<void> => {
  const prev = queues.get(msg.conversationId) ?? Promise.resolve();
  const next = prev.then(() => processWithLock(msg)).catch((err) => console.error('[chatbot] turn failed:', err));
  queues.set(msg.conversationId, next);
  void next.finally(() => { if (queues.get(msg.conversationId) === next) queues.delete(msg.conversationId); });
  return next;
};

// …and across server nodes: a short Mongo lease per conversation.
const LOCK_MS = 15_000;
const acquireLock = async (key: string, holder: string): Promise<boolean> => {
  for (let i = 0; i < 40; i++) {
    const now = new Date();
    try {
      await BotLock.updateOne({ _id: key, $or: [{ expiresAt: { $lt: now } }, { holder }] }, { $set: { holder, expiresAt: new Date(now.getTime() + LOCK_MS) } }, { upsert: true });
      return true;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      await new Promise((r) => setTimeout(r, 25 + i * 10));
    }
  }
  return false;
};

const processWithLock = async (msg: IncomingMessage) => {
  // Cheapest possible exit for the 99% case: not a bot conversation.
  const binding = (await getBinding(msg.conversationId)) ?? (await autoBind(msg));
  if (!binding) return;
  const holder = new mongoose.Types.ObjectId().toHexString();
  if (!(await acquireLock(msg.conversationId, holder))) return;
  try {
    await processMessage(msg, binding);
  } finally {
    await BotLock.deleteOne({ _id: msg.conversationId, holder }).catch(() => undefined);
  }
};

/** Session status after a turn. A fallback keeps the session alive (escalation counts). */
const STATUS_OF: Record<Outcome, SessionStatus> = {
  awaiting: 'active', completed: 'completed', handoff: 'handoff', fallback: 'active', step_limit: 'dropped', idle: 'completed',
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Billing note: the platform-generated messages sent while a conversation waits
// for a person (queue notice, timeout offer, "leave a message" acknowledgement,
// in processMessage below) are DELIBERATELY FREE — they are not bot answers, so
// they call sendBotMessage directly without chargeUsage.

/** Sender email for {{user.email}} (registered senders only; guests → ''). Cached 30 s. */
const emailCache = new Lru<string>(20_000, 30_000);
const senderEmail = async (senderId: string | null): Promise<string> => {
  if (!senderId || !mongoose.isValidObjectId(senderId)) return '';
  const hit = emailCache.get(senderId);
  if (hit !== undefined) return hit;
  const u = await User.findById(senderId).select('email').lean<{ email?: string }>();
  const email = u?.email ?? '';
  emailCache.set(senderId, email);
  return email;
};

// ── Turn ─────────────────────────────────────────────────────────────────────

const processMessage = async (msg: IncomingMessage, binding: IBotBinding): Promise<void> => {
  const t0 = performance.now();
  // The owner (or an agent) writing in the conversation never triggers the bot.
  if (msg.senderId && (msg.senderId === String(binding.ownerId) || msg.senderId === binding.assignedTo?.userId)) return;

  const bot = await liveBotById(binding.botId);
  if (!bot) return;
  const identity: BotIdentity = { id: bot.id, name: bot.name, avatarUrl: bot.avatarUrl };
  const said = normalize(msg.text);

  // A person is (or will be) handling this conversation: the bot stays silent…
  if (binding.control !== 'bot') {
    if (binding.control === 'waiting') {
      // …except "back to bot", and one queue notice / one timeout offer.
      if (BACK_TO_BOT_WORDS.has(said) || said === normalize(BACK_LABEL)) { await backToBot(msg.conversationId); return; }
      if (said === normalize(LEAVE_MESSAGE)) {
        if (!binding.ticketId) {
          const ticketId = await createHandoffTicket(msg.conversationId, { requesterId: msg.senderId, requesterName: msg.senderName, lastMessage: msg.text, details: {}, botName: bot.name });
          await BotBinding.updateOne({ _id: msg.conversationId }, { $set: { ticketId } });
          invalidateBinding(msg.conversationId);
        }
        await sendBotMessage(msg.conversationId, identity, { text: 'Thanks — the team will reply here as soon as possible.' }, msg.createdAt, msg.messageId);
        return;
      }
      const waited = binding.requestedAt ? Date.now() - new Date(binding.requestedAt).getTime() : 0;
      if (waited > WAIT_TIMEOUT_MS && !binding.timeoutOffered) {
        await markQueueNotice(msg.conversationId, 'timeoutOffered');
        await sendBotMessage(msg.conversationId, identity, {
          text: 'Sorry for the wait — everyone is busy right now.',
          buttons: [{ id: 'leave', label: LEAVE_MESSAGE }, { id: 'bot', label: BACK_LABEL }],
          prompt: { nodeId: '__waiting', kind: 'buttons' },
        }, msg.createdAt, msg.messageId);
      } else if (!binding.queueNoticeSent) {
        await markQueueNotice(msg.conversationId, 'queueNoticeSent');
        await sendBotMessage(msg.conversationId, identity, { text: "You're in the queue — someone from the team will join shortly." }, msg.createdAt, msg.messageId);
      }
    }
    return;
  }

  // Group chats: answer only when @mentioned, to the bot's own prompts, or on triggers.
  const mention = new RegExp(`(^|\\s)@${bot.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}\\b`, 'i');
  const mentioned = binding.scope === 'member' && mention.test(msg.text);
  const text = mentioned ? msg.text.replace(mention, ' ').trim() : msg.text;

  // One reply per incoming message, even with retries / reconnects / multiple nodes.
  try {
    await BotInbox.create({ _id: `${String(bot.id)}:${msg.messageId}` });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return;
    throw err;
  }

  const now = new Date();
  // Latest run: resume it while it is active (or waiting on a prompt) and not expired.
  let session = await BotSession.findOne({ botId: bot.id, conversationKey: msg.conversationId }).sort({ createdAt: -1 });
  // Greet again when this is a new run: never talked, the bot was (re)attached
  // or handed back after the last run, or the last run has expired. A run that
  // just ended stays quiet so finished flows don't loop.
  const firstContact = !session
    || (binding.since && session.createdAt < new Date(binding.since))
    || session.expiresAt < now;
  if (session && session.status === 'active' && session.expiresAt < now) {
    session.status = 'dropped';
    await session.save();
  }
  const resumable = !!session && session.expiresAt > now && (session.status === 'active' || session.awaiting);
  if (!resumable) session = null;
  const quiet = binding.scope === 'member' && !mentioned && !session?.awaiting;

  const version = session?.version ?? bot.liveVersion;
  const def = await loadDefinition(bot.id, version);
  if (!def) return;
  const owner = ownerCache.get(String(binding.ownerId)) ?? (await loadOwner(String(binding.ownerId)));
  if (!owner) return;
  ownerCache.set(String(binding.ownerId), owner);
  const tLoaded = performance.now();

  const result = await runTurn(
    def,
    session ? { flowId: session.flowId, nodeId: session.nodeId, awaiting: session.awaiting, retries: session.retries, vars: { ...session.vars }, misses: session.misses, lastFallback: session.lastFallback ?? undefined } : null,
    text,
    {
      firstContact: firstContact && binding.scope === 'dedicated',
      inSession: !!session || mentioned, // being @mentioned opens the conversation
      quiet,
      inHours: isWithinBusinessHours(def.settings.businessHours, now),
      system: systemVars({ userName: msg.senderName || 'there', email: await senderEmail(msg.senderId), conversationId: msg.conversationId, botName: bot.name }, now),
      secrets: bot.secrets,
      fetchJson,
    },
  );
  const tTurn = performance.now();
  if (result.unmatched) logUnmatched(bot.id, msg.text, msg.conversationId);

  // Billing: one 'chatbot' unit per reply, charged for the whole turn UP FRONT in
  // a single idempotent charge. If the owner can't pay, the turn is all-or-nothing:
  // nothing is sent, the session is not advanced and no hand-over happens.
  if (result.outputs.length) {
    try {
      await chargeUsage({ user: owner, serviceKey: SERVICE_KEYS.CHATBOT, units: result.outputs.length, idempotencyKey: `chatbot:turn:${msg.messageId}`, description: `Chatbot replies ×${result.outputs.length} (${bot.name})`, source: { channel: 'bot', conversationId: msg.conversationId, label: bot.name } });
    } catch (err) {
      console.warn(`[chatbot] turn not sent for bot ${String(bot.id)} (conv ${msg.conversationId}, ${result.outputs.length} replies): ${(err as Error).message}`);
      return;
    }
    void markReadByBot(msg.conversationId, String(binding.ownerId), msg.messageId).catch(() => undefined);
  }

  // Disable buttons on the prompt this message answered (or that a new prompt replaces).
  const wasAwaiting = !!session?.awaiting;
  if (wasAwaiting || result.outputs.some((o) => o.prompt)) await closeInteractive(msg.conversationId, wasAwaiting ? msg.text : null);

  let sent = 0;
  let firstReplyAt = 0;
  let after = msg.createdAt;
  for (const out of result.outputs) {
    if (out.delayMs) {
      emitBotTyping(msg.conversationId, identity, true);
      await sleep(Math.min(out.delayMs, 3000));
      emitBotTyping(msg.conversationId, identity, false);
    }
    const m = await sendBotMessage(msg.conversationId, identity, out, after, msg.messageId);
    after = m.createdAt;
    if (!firstReplyAt) firstReplyAt = performance.now();
    sent += 1;
  }

  // Persist the run (single write). Quiet turns that did nothing leave no trace.
  const last = result.trace[result.trace.length - 1];
  const fields = {
    flowId: result.state.flowId,
    nodeId: result.state.nodeId,
    awaiting: result.state.awaiting,
    retries: result.state.retries,
    vars: result.state.vars,
    misses: result.state.misses ?? 0,
    lastFallback: result.state.lastFallback ?? null,
    status: STATUS_OF[result.outcome],
    expiresAt: new Date(now.getTime() + def.settings.sessionTimeoutMinutes * 60_000),
    ...(last ? { lastFlowId: last.flowId, lastNodeId: last.nodeId } : {}),
  };
  if (session && result.startedFlowId) {
    // A new run starts: an interrupted active run is dropped where it stopped; a finished one keeps its status.
    await BotSession.updateOne({ _id: session._id }, session.status === 'active' ? { $set: { status: 'dropped' } } : { $set: { awaiting: false, flowId: null, nodeId: null } });
    session = null;
  }
  if (session) {
    // Never downgrade a completed run (e.g. its follow-up menu got an unmatched reply).
    const status = session.status === 'completed' && fields.status === 'active' ? 'completed' : fields.status;
    await BotSession.updateOne({ _id: session._id }, { $set: { ...fields, status }, $inc: { replies: sent } });
  } else if (result.startedFlowId) {
    await BotSession.create({
      botId: bot.id, version: bot.liveVersion, conversationKey: msg.conversationId, triggerId: result.triggerId ?? '',
      startFlowId: result.startedFlowId, replies: sent, purgeAt: new Date(now.getTime() + 90 * 86_400_000), ...fields,
    });
  }

  if (DEBUG) {
    const r = (x: number) => Math.round(x * 10) / 10;
    console.log(`[chatbot] turn conv=${msg.conversationId} load=${r(tLoaded - t0)}ms engine=${r(tTurn - tLoaded)}ms firstReply=${firstReplyAt ? r(firstReplyAt - t0) : '-'}ms total=${r(performance.now() - t0)}ms replies=${sent}`);
  }

  // Hand-over: the conversation goes to the team (bot silent until hand-back / back-to-bot).
  if (result.handoff) {
    const ticket = result.handoff.target === 'ticket' || !isWithinBusinessHours(def.settings.businessHours, now);
    await requestHuman(msg.conversationId, ticket
      ? { ticket: { requesterId: msg.senderId, requesterName: msg.senderName, email: result.state.vars.email, lastMessage: msg.text, details: result.state.vars, botName: bot.name } }
      : {});
    await markQueueNotice(msg.conversationId, 'queueNoticeSent'); // the hand-over message already told them
  }
};

/** Run the welcome flow in a freshly created "Chat with <bot>" conversation. */
export const startWelcome = (conversationId: string, userId: string, userName: string) =>
  handleIncomingMessage({ conversationId, messageId: `welcome-${conversationId}`, text: '', senderId: userId, senderName: userName, createdAt: new Date() });
