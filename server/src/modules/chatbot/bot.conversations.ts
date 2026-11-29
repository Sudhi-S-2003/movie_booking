/**
 * "Chat with <bot>": the caller's dedicated conversation with a live bot, and
 * the people who may handle a bot's conversations (agent picker).
 */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { Errors } from '../../core/http/errors.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';
import { withTransaction } from '../../db/transaction.js';
import { UserRole } from '../../constants/enums.js';
import { User } from '../../models/user.model.js';
import { Conversation, ConversationParticipant, ROLE_RANK } from '../chat/models/chat.model.js';
import type { Actor } from './bot.access.js';
import { invalidateBinding } from './bot.cache.js';
import { Bot, BotBinding, type IBotBinding } from './models/bot.model.js';

/**
 * Who may chat with a bot: its owner, users under the owner in the reseller
 * tree (the owner's portal), and everyone for bots owned by platform staff.
 */
const canChatWith = async (actor: Actor & { ancestors?: unknown[] }, ownerId: mongoose.Types.ObjectId): Promise<boolean> => {
  if (String(actor._id) === String(ownerId)) return true;
  if ((actor.ancestors ?? []).some((a) => String(a) === String(ownerId))) return true;
  const owner = await User.findById(ownerId).select('role').lean();
  return !!owner && (owner.role === UserRole.SUPER_ADMIN || owner.role === UserRole.ADMIN);
};

/** Idempotent: returns the caller's existing conversation with this bot, or creates + binds one. */
export const startBotConversation = async (actor: Actor & { ancestors?: unknown[] }, botId: string) => {
  if (!mongoose.isValidObjectId(botId)) throw Errors.notFound('Bot');
  const bot = await Bot.findOne({ _id: botId, status: 'live', 'channels.inApp': true }).select('name avatarUrl ownerId').lean();
  if (!bot || !(await canChatWith(actor, bot.ownerId))) throw Errors.notFound('Bot');
  if (String(bot.ownerId) === String(actor._id)) throw Errors.badRequest('Use the test chat in the editor to talk to your own bot');

  const existing = await BotBinding.findOne({ botId: bot._id, userId: actor._id, scope: 'dedicated' }).select('_id').lean();
  if (existing && (await Conversation.exists({ _id: existing._id, isActive: true }))) return { conversationId: existing._id, created: false };

  const conversationId = new mongoose.Types.ObjectId();
  await withTransaction(async (session) => {
    await Conversation.create([{
      _id: conversationId,
      type: 'bot', // the caller is the only member; the bot (binding) is the other side
      title: bot.name,
      ...(bot.avatarUrl ? { avatarUrl: bot.avatarUrl } : {}),
      createdBy: actor._id,
      publicName: `b-${randomBytes(5).toString('hex')}`,
      participantCount: 1,
      isActive: true,
    }], { session });
    // Only the user is a member: the bot owner's chat list stays clean, and the team joins on take-over.
    await ConversationParticipant.insertMany([{ conversationId, userId: actor._id, role: 'owner', roleRank: ROLE_RANK.owner }], { session });
    await BotBinding.create([{ _id: String(conversationId), botId: bot._id, ownerId: bot.ownerId, userId: actor._id, scope: 'dedicated', control: 'bot', since: new Date(), createdBy: actor._id }], { session });
  });
  invalidateBinding(String(conversationId));
  // Welcome flow, after commit (never blocks the response).
  const { startWelcome } = await import('./bot.runtime.js');
  void startWelcome(String(conversationId), String(actor._id), actor.name ?? '');
  return { conversationId: String(conversationId), created: true };
};

/** People who may handle this bot's conversations: owner, owner's managers, support agents. Max 20. */
export const listAgents = async (binding: Pick<IBotBinding, 'ownerId'>, q: string) => {
  const owner = await User.findById(binding.ownerId).select('ancestors').lean();
  const scope = {
    $or: [
      { _id: binding.ownerId },
      { _id: { $in: owner?.ancestors ?? [] } },
      { role: { $in: [UserRole.SUPER_ADMIN, UserRole.ADMIN] } },
      { permissions: 'support.manage' },
    ],
  };
  const text = q.trim().slice(0, 40);
  const filter = text
    ? { $and: [scope, { $or: [{ name: { $regex: escapeRegex(text), $options: 'i' } }, { username: { $regex: `^${escapeRegex(text.toLowerCase())}` } }] }, { status: 'active' }] }
    : { $and: [scope, { status: 'active' }] };
  const users = await User.find(filter).select('name username avatarUrl profilePicture').sort({ name: 1 }).limit(20).lean<{ _id: unknown; name?: string; username?: string; avatarUrl?: string; profilePicture?: string }[]>();
  return users.map((u) => ({ userId: String(u._id), name: u.name ?? '', username: u.username ?? '', avatarUrl: u.avatarUrl || u.profilePicture || '' }));
};

/** Live in-app bots the caller may start a conversation with (excluding their own). Max 20. */
export const listAvailableBots = async (actor: Actor & { ancestors?: unknown[] }, q: string) => {
  const staff = await User.find({ role: { $in: [UserRole.SUPER_ADMIN, UserRole.ADMIN] } }).select('_id').limit(200).lean();
  const owners = [...new Set([...(actor.ancestors ?? []).map(String), ...staff.map((s) => String(s._id))])].filter((id) => id !== String(actor._id));
  const text = q.trim().slice(0, 60);
  // Served by { ownerId, status } on bots.
  const bots = await Bot.find({
    ownerId: { $in: owners.map((id) => new mongoose.Types.ObjectId(id)) },
    status: 'live',
    'channels.inApp': true,
    ...(text ? { name: { $regex: escapeRegex(text), $options: 'i' } } : {}),
  }).select('name avatarUrl description ownerId').sort({ name: 1 }).limit(20).lean();
  const ownerNames = new Map((await User.find({ _id: { $in: bots.map((b) => b.ownerId) } }).select('name').lean()).map((u) => [String(u._id), (u as { name?: string }).name ?? '']));
  return bots.map((b) => ({ botId: String(b._id), name: b.name, avatarUrl: b.avatarUrl, description: b.description, ownerName: ownerNames.get(String(b.ownerId)) ?? '' }));
};
