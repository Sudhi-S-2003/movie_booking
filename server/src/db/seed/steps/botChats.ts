import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { User } from '../../../models/user.model.js';
import { ChatMessage, ChatReadCursor, Conversation, ConversationParticipant, ROLE_RANK } from '../../../modules/chat/models/chat.model.js';
import { Bot, BotBinding } from '../../../modules/chatbot/models/bot.model.js';
import type { BotBlock } from '../../../modules/chatbot/bot.contract.js';
import { log } from '../helpers.js';

type Turn =
  | { from: 'user'; text: string; minutesAgo: number }
  | { from: 'bot'; blocks: BotBlock[]; minutesAgo: number; open?: boolean };

/**
 * A finished "Chat with a bot" conversation between a customer and the FAQ
 * bot, so a fresh reset shows bot bubbles, buttons and the bot/live switch.
 *
 * Written directly, the same way as the other demo chats: going through
 * startBotConversation would run the live welcome flow, which bills the
 * owner and sends asynchronously after this script may have closed the DB.
 * The shape matches startBotConversation exactly: a 'bot' conversation whose
 * only participant is the customer, bound 'dedicated' with control 'bot'.
 */
export const seedBotChats = async () => {
  log('🤖', 'Seeding demo bot chat...');
  const [customer, bot] = await Promise.all([
    User.findOne({ username: 'john_movie_fan' }).select('_id name').lean(),
    Bot.findOne({ name: 'FAQ', status: 'live', 'channels.inApp': true }).select('_id name avatarUrl ownerId').lean(),
  ]);
  if (!customer || !bot) { log('⚠️', 'Skipping bot chat: demo customer or FAQ bot missing'); return; }
  if (String(bot.ownerId) === String(customer._id)) { log('⚠️', 'Skipping bot chat: customer owns the bot'); return; }

  const conversationId = new mongoose.Types.ObjectId();
  const botId = String(bot._id);
  const botName = bot.name;
  await Conversation.create({
    _id: conversationId,
    type: 'bot',
    title: bot.name,
    ...(bot.avatarUrl ? { avatarUrl: bot.avatarUrl } : {}),
    createdBy: customer._id,
    publicName: `b-${randomBytes(5).toString('hex')}`,
    participantCount: 1,
    isActive: true,
  });
  await ConversationParticipant.create({ conversationId, userId: customer._id, role: 'owner', roleRank: ROLE_RANK.owner });

  const menu: BotBlock = {
    type: 'buttons',
    buttons: [
      { id: 'refund', label: 'Refunds', kind: 'reply' },
      { id: 'tickets', label: 'Where are my tickets?', kind: 'reply' },
      { id: 'agent', label: 'Talk to a person', kind: 'reply' },
    ],
  };
  const turns: Turn[] = [
    { from: 'bot', minutesAgo: 42, blocks: [{ type: 'text', text: `Hi ${customer.name.split(' ')[0]}! I can help with common questions. Pick a topic:` }, menu] },
    { from: 'user', minutesAgo: 41, text: 'Refunds' },
    { from: 'bot', minutesAgo: 41, blocks: [{ type: 'text', text: 'Cancelled shows are refunded to your wallet automatically within a few minutes. For other cancellations, open My Tickets and choose "Cancel booking" up to 2 hours before the show.' }] },
    { from: 'bot', minutesAgo: 41, open: true, blocks: [{ type: 'text', text: 'Anything else?' }, menu] },
  ];

  // The answered prompt gets its buttons disabled, the last one stays open — as the runtime leaves it.
  let turnId = new mongoose.Types.ObjectId();
  const docs = turns.map((t) => {
    const at = new Date(Date.now() - t.minutesAgo * 60_000);
    const _id = new mongoose.Types.ObjectId();
    if (t.from === 'user') {
      turnId = _id;
      return { _id, conversationId, senderId: customer._id, senderName: customer.name, contentType: 'text', text: t.text, createdAt: at, updatedAt: at };
    }
    const text = t.blocks.filter((b): b is Extract<BotBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n');
    const hasButtons = t.blocks.some((b) => b.type === 'buttons');
    const payload: Record<string, unknown> = { v: 1, botId, turnId: String(turnId), blocks: t.blocks };
    if (hasButtons) payload.interactive = t.open ? { nodeId: 'menu', state: 'open' } : { nodeId: 'menu', state: 'answered', answer: 'Refunds' };
    return { _id, conversationId, senderName: botName, contentType: 'bot', text, bot: payload, createdAt: at, updatedAt: at };
  });
  await ChatMessage.insertMany(docs);

  const last = docs[docs.length - 1]!;
  await Conversation.updateOne({ _id: conversationId }, {
    $set: { lastMessageId: last._id, lastMessageAt: last.createdAt, lastMessageText: last.text.slice(0, 120), lastMessageSender: botName },
    $inc: { messageCount: docs.length },
  });
  // The customer has read everything up to their own reply; the last bot answers are unread.
  const reply = docs.find((d) => d.contentType === 'text')!;
  await ChatReadCursor.create({ conversationId, userId: customer._id, lastReadMessageId: reply._id, lastReadAt: reply.createdAt });
  await BotBinding.create({
    _id: String(conversationId), botId: bot._id, ownerId: bot.ownerId, userId: customer._id,
    scope: 'dedicated', control: 'bot', since: new Date(Date.now() - 43 * 60_000), createdBy: customer._id,
  });

  log('✅', `Bot chat seeded: ${customer.name} ↔ ${bot.name}`);
};
