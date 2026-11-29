/**
 * Conversation control for bot-bound conversations (bot ↔ live agent).
 *
 *   bot ──request-human──▶ waiting ──take-over / assign──▶ live
 *    ▲                       │                               │
 *    └──── back-to-bot ──────┘◀──────────── hand-back ───────┘
 *
 * State lives on BotBinding (cached; see bot.cache). Every transition posts a
 * system message in the thread and emits:
 *   conversation_control_changed → conversation room (chat-messages namespace)
 *   handoff_queue_changed        → bot owner's user room (chat-list namespace) + support:staff (support-list namespace)
 * Contract: docs/chatbot/DESIGN.md → "Live agent handoff".
 */
import mongoose from 'mongoose';
import { Errors } from '../../core/http/errors.js';
import { ConversationParticipant, ChatMessage, Conversation } from '../chat/models/chat.model.js';
import { broadcastAndPostProcessMessage } from '../chat/services/chatAction.service.js';
import { getChatListNamespace, getChatMessagesNamespace, getSupportListNamespace } from '../../socket/index.js';
import { rooms } from '../../socket/events.js';
import { hasPermission, isStaff } from '../access/access.service.js';
import { User } from '../../models/user.model.js';
import { UserRole } from '../../constants/enums.js';
import { Issue } from '../support/support.model.js';
import { emitSupportActivity } from '../support/socket/supportList.channel.js';
import { publishWebhookEvent } from '../webhooks/webhook.publisher.js';
import { canManageOwner, type Actor } from './bot.access.js';
import { bindingCache, invalidateBinding } from './bot.cache.js';
import { Bot, BotBinding, type ControlMode, type IBotBinding } from './models/bot.model.js';

export const CONVERSATION_CONTROL_CHANGED = 'conversation_control_changed';
export const HANDOFF_QUEUE_CHANGED = 'handoff_queue_changed';
/** Waiting longer than this → offer to leave a message (ticket) or go back to the bot. */
export const WAIT_TIMEOUT_MS = 10 * 60_000;

export interface ControlState {
  /** The caller may take over / assign / hand back (set per request). */
  canManage: boolean;
  conversationId: string;
  botId: string;
  mode: ControlMode;
  assignedTo: IBotBinding['assignedTo'];
  requestedAt: string | null;
  since: string;
}
export const toControl = (b: IBotBinding, canManage = false): ControlState => ({
  canManage,
  conversationId: b._id,
  botId: String(b.botId),
  mode: b.control,
  assignedTo: b.assignedTo ?? null,
  requestedAt: b.requestedAt ? new Date(b.requestedAt).toISOString() : null,
  since: new Date(b.since).toISOString(),
});

export const getBinding = async (conversationId: string): Promise<IBotBinding | null> => {
  const hit = bindingCache.get(conversationId);
  if (hit !== undefined) return hit;
  const b = mongoose.isValidObjectId(conversationId) ? await BotBinding.findById(conversationId).lean<IBotBinding>() : null;
  bindingCache.set(conversationId, b ?? null);
  return b ?? null;
};

const emit = (b: IBotBinding) => {
  // Socket payloads are per-room, so they never carry the per-user `canManage`.
  const { canManage: _perUser, ...state } = toControl(b);
  try { getChatMessagesNamespace().to(rooms.conversation(b._id)).emit(CONVERSATION_CONTROL_CHANGED, state); } catch { /* no socket layer */ }
  const queue = { ...state, ownerId: String(b.ownerId) };
  try { getChatListNamespace().to(rooms.user(String(b.ownerId))).emit(HANDOFF_QUEUE_CHANGED, queue); } catch { /* no socket layer */ }
  try { getSupportListNamespace().to(rooms.supportStaff).emit(HANDOFF_QUEUE_CHANGED, queue); } catch { /* no socket layer */ }
};

/** A system line in the thread ("You're now chatting with Priya"). */
export const postSystemMessage = async (conversationId: string, text: string) => {
  const message = await ChatMessage.create({ conversationId: new mongoose.Types.ObjectId(conversationId), senderName: 'System', contentType: 'system', text, isSystem: true });
  await Conversation.updateOne({ _id: conversationId }, { $set: { lastMessageId: message._id, lastMessageAt: message.createdAt, lastMessageText: text, lastMessageSender: 'System' }, $inc: { messageCount: 1 } });
  await broadcastAndPostProcessMessage(message, conversationId, 'System', text, null, { fromBot: true });
};

const update = async (conversationId: string, set: Partial<IBotBinding>): Promise<IBotBinding> => {
  const b = await BotBinding.findByIdAndUpdate(conversationId, { $set: set }, { new: true }).lean<IBotBinding>();
  if (!b) throw Errors.notFound('Conversation');
  invalidateBinding(conversationId);
  emit(b);
  return b;
};

const botName = async (b: IBotBinding) => (await Bot.findById(b.botId).select('name').lean())?.name ?? 'the bot';

// ── Authorization ────────────────────────────────────────────────────────────

/** Staff for a bot conversation: the bot owner, their managers (staff / reseller), or support agents. */
export const isConversationStaff = async (actor: Actor, b: IBotBinding): Promise<boolean> =>
  String(actor._id) === String(b.ownerId) || hasPermission(actor as never, 'support.manage') || (await canManageOwner(actor, b.ownerId));

const isParticipant = async (actor: Actor, conversationId: string) =>
  !!(await ConversationParticipant.exists({ conversationId, userId: actor._id }));

export const loadBindingFor = async (actor: Actor, conversationId: string, need: 'staff' | 'participant' | 'any'): Promise<IBotBinding> => {
  const b = await getBinding(conversationId);
  if (!b) throw Errors.notFound('Bot conversation');
  const staff = await isConversationStaff(actor, b);
  const ok = need === 'staff' ? staff : need === 'participant' ? (await isParticipant(actor, conversationId)) : staff || (await isParticipant(actor, conversationId));
  if (!ok) throw need === 'staff' && (await isParticipant(actor, conversationId)) ? Errors.forbidden('Only the team can do this') : Errors.notFound('Bot conversation');
  return b;
};

// ── Transitions ──────────────────────────────────────────────────────────────

export interface HandoffTicketInput { requesterId: string | null; requesterName: string; email?: string | undefined; lastMessage: string; details: Record<string, string>; botName: string }

export const createHandoffTicket = async (conversationId: string, t: HandoffTicketInput) => {
  const details = Object.entries(t.details).map(([k, v]) => `${k}: ${v}`).join('\n');
  const issue = await Issue.create({
    ...(t.requesterId
      ? { userId: new mongoose.Types.ObjectId(t.requesterId), role: 'User', isGuest: false }
      : { role: 'Guest', isGuest: true, guestInfo: { name: t.requesterName || 'Guest', email: t.email || 'unknown@guest.invalid' } }),
    category: 'chatbot',
    title: `Chat handoff from ${t.botName}`.slice(0, 120),
    description: `Conversation ${conversationId}\nLast message: ${t.lastMessage.slice(0, 500)}${details ? `\n\nCollected details:\n${details}` : ''}`,
    priority: (t.details.priority ?? '').toLowerCase() === 'high' ? 'HIGH' : 'MEDIUM',
    metadata: { url: `/chat/${conversationId}` },
  });
  emitSupportActivity(issue);
  publishWebhookEvent('ticket.created', { kind: 'ticket', ticketId: String(issue._id) }, {
    ticketId: String(issue._id), title: issue.title, category: issue.category, priority: issue.priority,
    status: issue.status, isGuest: issue.isGuest, userId: issue.userId ? String(issue.userId) : null, source: 'chatbot',
  });
  return String(issue._id);
};

/** → waiting. Called by the user (REST / "talk to a person") or by the bot's hand-over step. */
export const requestHuman = async (conversationId: string, opts: { ticket?: HandoffTicketInput | undefined } = {}) => {
  const b = await getBinding(conversationId);
  if (!b) throw Errors.notFound('Bot conversation');
  if (b.control !== 'bot') return b; // already waiting / live
  const ticketId = opts.ticket ? await createHandoffTicket(conversationId, opts.ticket) : null;
  return update(conversationId, { control: 'waiting', requestedAt: new Date(), since: new Date(), assignedTo: null, queueNoticeSent: false, timeoutOffered: false, ticketId });
};

/** → bot. Only from waiting (an assigned agent hands back instead). */
export const backToBot = async (conversationId: string) => {
  const b = await getBinding(conversationId);
  if (!b) throw Errors.notFound('Bot conversation');
  if (b.control === 'live') throw Errors.conflict('An agent is handling this chat');
  if (b.control === 'bot') return b;
  const next = await update(conversationId, { control: 'bot', requestedAt: null, since: new Date(), assignedTo: null });
  await postSystemMessage(conversationId, `You're chatting with ${await botName(b)} again.`);
  return next;
};

const assignTo = async (b: IBotBinding, userId: string) => {
  // The agent must be able to read and write in the thread.
  const joined = await ConversationParticipant.updateOne(
    { conversationId: b._id, userId },
    { $setOnInsert: { role: 'admin', roleRank: 1, joinedAt: new Date() }, $set: { mutedUntil: null } },
    { upsert: true },
  );
  if (joined.upsertedCount) await Conversation.updateOne({ _id: b._id }, { $inc: { participantCount: 1 } });
  const u = await User.findById(userId).select('name avatarUrl profilePicture').lean<{ name?: string; avatarUrl?: string; profilePicture?: string }>();
  if (!u) throw Errors.notFound('User');
  const name = u.name || 'An agent';
  const next = await update(b._id, { control: 'live', since: new Date(), assignedTo: { userId, name, avatarUrl: u.avatarUrl || u.profilePicture || '' } });
  await postSystemMessage(b._id, `You're now chatting with ${name}.`);
  return next;
};

export const takeOver = async (actor: Actor, conversationId: string) => {
  const b = await loadBindingFor(actor, conversationId, 'staff');
  if (b.control === 'live' && b.assignedTo?.userId === String(actor._id)) return b;
  return assignTo(b, String(actor._id));
};

export const assign = async (actor: Actor, conversationId: string, userId: string) => {
  const b = await loadBindingFor(actor, conversationId, 'staff');
  if (!mongoose.isValidObjectId(userId)) throw Errors.badRequest('Invalid user');
  const target = await User.findById(userId).select('role permissions ancestors status isProtected').lean();
  if (!target || !(await isConversationStaff({ ...(target as object), _id: target._id } as unknown as Actor, b))) throw Errors.badRequest('That person cannot handle this chat');
  return assignTo(b, userId);
};

export const handBack = async (actor: Actor, conversationId: string) => {
  const b = await loadBindingFor(actor, conversationId, 'staff');
  if (b.control === 'bot') return b;
  const who = b.assignedTo?.name ?? actor.name ?? 'The team';
  // The agent keeps the history but stops getting notifications for this thread.
  if (b.assignedTo) await ConversationParticipant.updateOne({ conversationId, userId: b.assignedTo.userId }, { $set: { mutedUntil: new Date('9999-12-31') } });
  const next = await update(conversationId, { control: 'bot', requestedAt: null, since: new Date(), assignedTo: null });
  await postSystemMessage(conversationId, `${who} handed the chat back to ${await botName(b)}.`);
  return next;
};

export const markQueueNotice = (conversationId: string, field: 'queueNoticeSent' | 'timeoutOffered') =>
  BotBinding.updateOne({ _id: conversationId }, { $set: { [field]: true } }).then(() => invalidateBinding(conversationId));

/** Staff queue: conversations waiting for / handled by a person. */
/**
 * Owners whose bot conversations the actor may handle, or null = everyone
 * (support.manage, super admin / admin). A reseller gets itself + its subtree
 * (indexed `ancestors` lookup), everyone else only themselves.
 */
const manageableOwners = async (actor: Actor): Promise<mongoose.Types.ObjectId[] | null> => {
  if (hasPermission(actor as never, 'support.manage') || isStaff(actor as never)) return null;
  if (actor.role !== UserRole.RESELLER) return [actor._id];
  const below = await User.distinct('_id', { ancestors: actor._id });
  return [actor._id, ...(below as mongoose.Types.ObjectId[])];
};

export const listHandoffs = async (actor: Actor, status: 'waiting' | 'live') => {
  const filter: Record<string, unknown> = { control: status };
  const owners = await manageableOwners(actor);
  // { ownerId: $in, control } + sort requestedAt → served by { ownerId, control, requestedAt }; null → { control, requestedAt }.
  if (owners) filter.ownerId = { $in: owners };
  const rows = await BotBinding.find(filter).sort({ requestedAt: 1, since: 1 }).limit(100).lean<IBotBinding[]>();
  const canByOwner = new Map<string, boolean>();
  for (const r of rows) {
    const k = String(r.ownerId);
    if (!canByOwner.has(k)) canByOwner.set(k, await isConversationStaff(actor, r));
  }
  const [bots, convs] = await Promise.all([
    Bot.find({ _id: { $in: [...new Set(rows.map((r) => String(r.botId)))] } }).select('name avatarUrl').lean(),
    Conversation.find({ _id: { $in: rows.map((r) => r._id) } }).select('title lastMessageText lastMessageAt type').lean(),
  ]);
  return rows.map((r) => {
    const bot = bots.find((x) => String(x._id) === String(r.botId));
    const c = convs.find((x) => String(x._id) === r._id) as { title?: string; lastMessageText?: string; lastMessageAt?: Date } | undefined;
    return { ...toControl(r, canByOwner.get(String(r.ownerId)) ?? false), ownerId: String(r.ownerId), botName: bot?.name ?? '', title: c?.title ?? '', lastMessageText: c?.lastMessageText ?? '', lastMessageAt: c?.lastMessageAt ?? null, ticketId: r.ticketId };
  });
};

// ── Bindings (which conversations a bot serves) ──────────────────────────────

export const bindConversation = async (actor: Actor, botId: mongoose.Types.ObjectId, ownerId: mongoose.Types.ObjectId, conversationId: string) => {
  if (!mongoose.isValidObjectId(conversationId)) throw Errors.badRequest('Invalid conversation');
  const conv = await Conversation.findById(conversationId).select('type createdBy').lean();
  if (!conv) throw Errors.notFound('Conversation');
  if (conv.type === 'system') throw Errors.badRequest('System conversations cannot have a bot');
  // The owner must be part of it (participant or API conversation creator); managers act for the owner.
  const ownerInIt = String(conv.createdBy) === String(ownerId) || !!(await ConversationParticipant.exists({ conversationId, userId: ownerId }));
  if (!ownerInIt) throw Errors.badRequest('The bot owner is not part of that conversation');
  const membership = await ConversationParticipant.findOne({ conversationId, userId: actor._id }).select('role').lean<{ role?: string }>();
  const actorOk = String(actor._id) === String(ownerId) || (await canManageOwner(actor, ownerId));
  if (!actorOk || (conv.type === 'group' && membership && !['owner', 'admin'].includes(membership.role ?? '') && String(actor._id) !== String(ownerId))) throw Errors.forbidden();
  const scope = conv.type === 'group' ? 'member' : 'dedicated';
  const b = await BotBinding.findOneAndUpdate(
    { _id: conversationId },
    { $set: { botId, ownerId, scope, createdBy: actor._id }, $setOnInsert: { control: 'bot', since: new Date() } },
    { upsert: true, new: true },
  ).lean<IBotBinding>();
  invalidateBinding(conversationId);
  return b!;
};

export const unbindConversation = async (botId: mongoose.Types.ObjectId, conversationId: string) => {
  await BotBinding.deleteOne({ _id: conversationId, botId });
  invalidateBinding(conversationId);
};
