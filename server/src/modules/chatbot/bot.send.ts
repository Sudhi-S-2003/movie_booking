/**
 * The one place bot replies enter a conversation. Persistence + conversation
 * bump happen here; fan-out (socket `new_message`, list activity/unread,
 * `message.created` webhook) goes through the SAME post-send hook human
 * messages use (chatAction.broadcastAndPostProcessMessage, `fromBot`), so bot
 * replies behave exactly like chat messages.
 *
 * Identity is server-derived (bot name/avatar from the Bot document).
 * Every reply is stored as contentType 'bot' with a structured BotPayload
 * (bot.contract.ts) plus a plain-text fallback in `text` (text + numbered
 * options) for previews, notifications, webhooks and older clients.
 */
import mongoose from 'mongoose';
import { Conversation, ChatMessage } from '../chat/models/chat.model.js';
import { broadcastAndPostProcessMessage } from '../chat/services/chatAction.service.js';
import { markReadUpTo } from '../chat/services/chatReadCursor.service.js';
import { getChatMessagesNamespace } from '../../socket/index.js';
import { emitChatReceipts } from '../chat/socket/chatMessages.channel.js';
import { rooms } from '../../socket/events.js';
import type { BotOutput } from './engine/engine.js';
import { BOT_MESSAGE_UPDATED, type BotBlock, type BotInputType, type BotMessageUpdated, type BotPayload } from './bot.contract.js';

export interface BotIdentity { id: mongoose.Types.ObjectId; name: string; avatarUrl: string }

const optionsText = (o: BotOutput) => (o.buttons ?? []).map((b, i) => `${i + 1}. ${b.label}${b.url ? ` — ${b.url}` : ''}`).join('\n');
export const renderOutputText = (o: BotOutput): string => [o.text, optionsText(o)].filter(Boolean).join('\n\n');

export const toBotPayload = (bot: BotIdentity, out: BotOutput, turnId: string): BotPayload => {
  const blocks: BotBlock[] = [];
  if (out.mediaUrl) blocks.push(out.mediaType === "file" ? { type: "file", url: out.mediaUrl } : { type: "image", url: out.mediaUrl });
  if (out.text) blocks.push({ type: "text", text: out.text });
  const isChoiceQuestion = out.prompt?.kind === "question";
  if (out.buttons?.length && !isChoiceQuestion)
    blocks.push({ type: "buttons", buttons: out.buttons.map((b) => ({ id: b.id, label: b.label, kind: b.url ? "url" as const : "reply" as const, ...(b.url ? { url: b.url } : {}) })) });
  if (out.buttons?.length && isChoiceQuestion) blocks.push({ type: "quickReplies", options: out.buttons.map((b) => ({ id: b.id, label: b.label })) });
  if (out.suggestions?.length) blocks.push({ type: "quickReplies", options: out.suggestions.map((s, i) => ({ id: `s${i}`, label: s })) });
  if (out.prompt?.kind === "question") blocks.push({ type: "question", variable: out.prompt.variable ?? "", inputType: (out.prompt.inputType ?? "text") as BotInputType });
  if (out.handoff) blocks.push({ type: "handoff", target: out.handoff });
  return {
    v: 1,
    botId: String(bot.id),
    turnId,
    blocks,
    ...(out.prompt ? { interactive: { nodeId: out.prompt.nodeId, state: "open" as const } } : {}),
    ...(out.delayMs ? { typingMs: out.delayMs } : {}),
  };
};

export const sendBotMessage = async (conversationId: string, bot: BotIdentity, out: BotOutput, after?: Date, turnId = "") => {
  // Replies must sort strictly after the triggering message.
  if (after) while (Date.now() <= after.getTime()) await new Promise((r) => setTimeout(r, 1));
  const fullText = renderOutputText(out) || (out.mediaUrl ? "Attachment" : "…");
  const message = new ChatMessage({
    conversationId: new mongoose.Types.ObjectId(conversationId),
    senderName: bot.name,
    ...(bot.avatarUrl ? { senderAvatarUrl: bot.avatarUrl } : {}),
    contentType: "bot",
    text: fullText.slice(0, 4000),
    attachments: out.mediaUrl ? [out.mediaUrl] : [],
    isSystem: false,
    bot: toBotPayload(bot, out, turnId),
  });
  await message.save();
  const preview = fullText.slice(0, 200);
  await Conversation.updateOne(
    { _id: conversationId },
    { $set: { lastMessageId: message._id, lastMessageAt: message.createdAt, lastMessageText: preview, lastMessageSender: bot.name }, $inc: { messageCount: 1 } },
  );
  await broadcastAndPostProcessMessage(message, conversationId, bot.name, preview, null, { fromBot: true });
  return message;
};

/** "Bot is typing…" — relayed with the same event shape clients already render. */
export const emitBotTyping = (conversationId: string, bot: BotIdentity, typing: boolean) => {
  try {
    const ns = getChatMessagesNamespace();
    const room = rooms.conversation(conversationId);
    if (typing) ns.to(room).emit('user_typing', { conversationId, userId: null, name: bot.name });
    else ns.to(room).emit('user_stop_typing', { conversationId, userId: null });
  } catch { /* socket layer absent (tests / worker) */ }
};

/**
 * The bot answers on behalf of the conversation owner, so the owner's read
 * cursor advances to the processed message → the sender sees read ticks.
 */
export const markReadByBot = async (conversationId: string, ownerId: string, messageId: string) => {
  const { markedIds, lastReadAt, lastReadMessageId } = await markReadUpTo({ conversationId, messageIds: [messageId], identity: { userId: ownerId } });
  if (!markedIds.length) return;
  try {
    emitChatReceipts(getChatMessagesNamespace(), conversationId, {
      userId: ownerId,
      messageIds: markedIds,
      readAt: new Date().toISOString(),
      lastReadAt: lastReadAt ? lastReadAt.toISOString() : null,
      lastReadMessageId,
    });
  } catch { /* socket layer absent */ }
};

/**
 * Close any still-open interactive bot message in the conversation (the user
 * answered it, or a newer prompt replaced it) and tell clients so buttons
 * render disabled. One indexed read + one write; no-op when nothing is open.
 */
export const closeInteractive = async (conversationId: string, answer: string | null) => {
  const open = await ChatMessage.find({ conversationId, contentType: 'bot', 'bot.interactive.state': 'open' }).select('_id bot.interactive').lean();
  if (!open.length) return;
  const state = answer !== null ? 'answered' : 'expired';
  await ChatMessage.updateMany(
    { _id: { $in: open.map((m) => m._id) } },
    { $set: { 'bot.interactive.state': state, ...(answer !== null ? { 'bot.interactive.answer': answer.slice(0, 200) } : {}) } },
  );
  try {
    const ns = getChatMessagesNamespace();
    for (const m of open) {
      const interactive = { ...(m.bot?.interactive ?? { nodeId: '' }), state, ...(answer !== null ? { answer: answer.slice(0, 200) } : {}) } as BotMessageUpdated['interactive'];
      ns.to(rooms.conversation(conversationId)).emit(BOT_MESSAGE_UPDATED, { conversationId, messageId: String(m._id), interactive } satisfies BotMessageUpdated);
    }
  } catch { /* socket layer absent */ }
};
