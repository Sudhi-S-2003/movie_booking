import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import { Conversation, ChatMessage } from '../models/chat.model.js';
import type { ChatMessageDoc } from '../models/chat.model.js';
import { meterUserById, type MeterOutcome } from '../../billing/meter.js';
import { chatUnitsForMessage } from '../../billing/chatUnits.js';
import { SERVICE_KEYS } from '../../catalog/catalog.registry.js';
import { withTransaction } from '../../../db/transaction.js';
import { withSession } from '../../../utils/transaction.util.js';
import { getChatMessagesNamespace } from '../../../socket/index.js';
import { emitNewMessage, emitMessageDeleted } from '../socket/chatMessages.channel.js';
import { emitListActivity } from './chatFanout.service.js';
import { publishWebhookEvent } from '../../webhooks/webhook.publisher.js';
import { kickOutbox, stageWebhookEvent } from '../../webhooks/webhook.outbox.js';
import type { ParticipantRole } from '../models/chat.model.js';
import { getMembership, isManagerRole } from './conversationParticipants.service.js';

import { markSentMessageRead } from './chatReadCursor.service.js';
import { chatPriceTierFor } from './chatPricing.js';
import { handleIncomingMessage as runChatbot } from '../../chatbot/bot.runtime.js';

/** `message.created` webhook body (shared by every send path). */
export const messageCreatedPayload = (
  message: { _id: unknown; senderId?: unknown; senderName: string; contentType: string; text: string; createdAt: Date; forwarded?: boolean | undefined },
  conversationId: string,
  conversationType: string,
) => ({
  conversationId,
  conversationType,
  message: {
    _id: String(message._id),
    senderId: message.senderId ? String(message.senderId) : null,
    senderName: message.senderName,
    contentType: message.contentType,
    text: message.text,
    createdAt: message.createdAt,
    forwarded: !!message.forwarded,
  },
});

/**
 * Stage the `message.created` webhook in the send transaction (outbox).
 * Returns the outbox event id; pass it to `broadcastAndPostProcessMessage`
 * so it is dispatched right after commit.
 */
export const stageMessageCreated = (
  message: Parameters<typeof messageCreatedPayload>[0],
  conversationId: string,
  conversationType: string,
  session: ClientSession | null | undefined,
): Promise<string> =>
  stageWebhookEvent('message.created', { kind: 'conversation', conversationId }, messageCreatedPayload(message, conversationId, conversationType), session);

export const saveAndEmitMessage = async (
  conversationId: string,
  userId: any, // string or null for guest
  userName: string,
  normalizedMsg: any,
  previewText: string,
  res: any, // receives the 402/403 when billing rejects the message
  isGuest: boolean = false,
  billingUserId: string | null = null, // used if guest
  /** Extra persisted fields (e.g. forwarding markers, senderGuestId). Billing is unchanged. */
  extraFields: Record<string, unknown> = {},
) => {
  const guardId = isGuest && billingUserId ? billingUserId : String(userId);

  type TxResult =
    | { ok: true; message: ChatMessageDoc; tokens: MeterOutcome; outboxEventId: string }
    | { ok: false; status: number; body: Record<string, unknown> };

  const outcome = await withTransaction<TxResult>(async (session) => {
    const priceTier = await chatPriceTierFor(conversationId, session);
    const tokens = await meterUserById(res, guardId, {
      priceTier,
      serviceKey: SERVICE_KEYS.CHAT,
      units: chatUnitsForMessage(normalizedMsg),
      description: isGuest ? 'Chat: guest message' : 'Chat: message',
      source: isGuest ? { channel: 'guest', conversationId, label: userName } : { channel: 'app', conversationId },
      session,
    });
    if (!tokens) return { ok: false, status: 402, body: {} };

    const messageDoc: Record<string, unknown> = {
      conversationId,
      senderId: userId,
      senderName: userName,
      contentType: normalizedMsg.contentType,
      text: normalizedMsg.text,
      attachments: normalizedMsg.attachments,
      isSystem: false,
    };
    if (normalizedMsg.emoji !== undefined) messageDoc.emoji = normalizedMsg.emoji;
    if (normalizedMsg.contact !== undefined) messageDoc.contact = normalizedMsg.contact;
    if (normalizedMsg.location !== undefined) messageDoc.location = normalizedMsg.location;
    if (normalizedMsg.date !== undefined) messageDoc.date = normalizedMsg.date;
    if (normalizedMsg.event !== undefined) messageDoc.event = normalizedMsg.event;
    Object.assign(messageDoc, extraFields);
    if (normalizedMsg.replyTo) {
      messageDoc.replyTo = {
        messageId: normalizedMsg.replyTo.messageId,
        senderName: normalizedMsg.replyTo.senderName,
        text: normalizedMsg.replyTo.text,
      };
    }

    const [createdMessage] = await ChatMessage.create([messageDoc], withSession(session));
    const message = createdMessage!;

    const conv = await Conversation.findOneAndUpdate(
      { _id: conversationId },
      {
        $set: {
          lastMessageId: message._id,
          lastMessageAt: message.createdAt,
          lastMessageText: previewText,
          lastMessageSender: userName,
        },
        $inc: { messageCount: 1 },
      },
      { ...withSession(session), projection: { type: 1 } },
    ).lean();

    // Transactional outbox: the webhook event commits with the message.
    const outboxEventId = await stageMessageCreated(message, conversationId, conv?.type ?? 'direct', session);

    return { ok: true, message, tokens, outboxEventId };
  });

  return outcome;
};

export interface PostSendOptions {
  /** Signed-link guest sender. */
  guest?: { guestId: string; name: string };
  /**
   * Outbox event staged in the send transaction. When absent (legacy
   * callers) the `message.created` webhook is recorded now instead.
   */
  outboxEventId?: string;
  /** Bot reply (chatbot/bot.send): skip the sender read cursor and the bot trigger (no self-reply loops). */
  fromBot?: boolean;
}

/**
 * The single post-send hook for every message path (normal, guest,
 * forwarded, longtext user + guest): socket fan-out, sidebar activity,
 * `message.created` webhook, sender read cursor, chatbot trigger.
 *
 * The 6th argument used to be `isGuest: boolean`; a boolean is still
 * accepted (guest identity then comes from `userName` only, no guestId).
 * The 7th argument carries hook flags: `fromBot` (bot replies — chatbot
 * module's bot.send) skips the chatbot trigger so bots never answer bots.
 */
export const broadcastAndPostProcessMessage = async (
  message: any,
  conversationId: string,
  userName: string,
  previewText: string,
  userId: any,
  opts: PostSendOptions | boolean = {},
  flags: { fromBot?: boolean } = {},
) => {
  const options: PostSendOptions = { ...(typeof opts === 'boolean' ? {} : opts), ...(flags.fromBot ? { fromBot: true } : {}) };
  const conversation = await Conversation.findOne({ _id: conversationId, isActive: true });
  if (!conversation) {
    kickOutbox(options.outboxEventId);
    return;
  }

  try {
    const chatMsgNs = getChatMessagesNamespace();
    emitNewMessage(chatMsgNs, conversationId, {
      ...message.toObject(),
      deliveryStatus: 'sent',
    });
  } catch { /* socket layer absent (tests / worker) */ }

  // One emit per conversation to its list room — only online members get it,
  // no roster scan (see chatFanout.service).
  emitListActivity({
    conversationId,
    lastMessageAt: message.createdAt.toISOString(),
    lastMessageText: previewText,
    lastMessageSender: userName,
    messageCount: conversation.messageCount,
  });

  // Outgoing webhooks: never blocks / fails the request.
  if (options.outboxEventId) kickOutbox(options.outboxEventId);
  else void publishWebhookEvent('message.created', { kind: 'conversation', conversationId }, messageCreatedPayload(message, conversationId, conversation.type));

  if (options.fromBot) return;

  if (options.guest) {
    markSentMessageRead({
      guestId: options.guest.guestId,
      externalUserName: options.guest.name,
      conversationId,
      messageId: message._id,
      messageCreatedAt: message.createdAt,
    }).catch(() => {});
  } else if (userId) {
    markSentMessageRead({
      userId: String(userId),
      conversationId,
      messageId: message._id,
      messageCreatedAt: message.createdAt,
    }).catch(() => {});
  }

  // Chatbot v2: runs after commit + fan-out; the sender never waits on it.
  void runChatbot({
    conversationId,
    messageId: String(message._id),
    text: message.text || '',
    senderId: options.guest || !userId ? null : String(userId),
    senderName: options.guest?.name ?? userName,
    createdAt: message.createdAt,
  });
};

export type DeleteActor =
  | { kind: 'user'; userId: string }
  | { kind: 'guest'; guestId: string };

export type DeleteOutcome =
  | { ok: true; message: ChatMessageDoc }
  | { ok: false; status: number; code: string; message: string };

const notFound: DeleteOutcome = { ok: false, status: 404, code: 'NOT_FOUND', message: 'Message not found' };

/**
 * Soft-delete a message (text replaced, contentType → system).
 *
 *   • registered users must be members of the conversation; they may delete
 *     their own messages, and group owners/admins may delete anyone's;
 *   • signed-link guests may delete only messages carrying their guestId;
 *   • system messages (incl. already-deleted ones) are never deletable.
 */
export const performDeleteMessage = async (args: {
  messageId: string;
  conversationId: string;
  actor: DeleteActor;
}): Promise<DeleteOutcome> => {
  const { messageId, conversationId, actor } = args;
  if (!mongoose.isValidObjectId(messageId) || !mongoose.isValidObjectId(conversationId)) return notFound;

  let role: ParticipantRole | undefined;
  if (actor.kind === 'user') {
    const membership = await getMembership(conversationId, actor.userId);
    if (!membership) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Conversation not found' };
    role = membership.role;
  }

  const existing = await ChatMessage.findOne(
    { _id: messageId, conversationId },
    { senderId: 1, senderGuestId: 1, isSystem: 1, contentType: 1 },
  ).lean();
  if (!existing) return notFound;
  if (existing.isSystem || existing.contentType === 'system') {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: 'System messages cannot be deleted' };
  }

  let allowed = false;
  if (actor.kind === 'guest') {
    allowed = !existing.senderId && !!existing.senderGuestId && existing.senderGuestId === actor.guestId;
  } else if (existing.senderId && String(existing.senderId) === String(actor.userId)) {
    allowed = true;
  } else if (isManagerRole(role)) {
    const conv = await Conversation.findById(conversationId, { type: 1 }).lean();
    allowed = conv?.type === 'group';
  }
  if (!allowed) return { ok: false, status: 403, code: 'FORBIDDEN', message: 'You can only delete your own messages' };

  const message = await ChatMessage.findOneAndUpdate(
    { _id: messageId, conversationId, isSystem: false, contentType: { $ne: 'system' } },
    { text: 'This message was deleted', attachments: [], contentType: 'system' as const },
    { returnDocument: 'after' },
  );
  if (!message) return notFound;

  try {
    emitMessageDeleted(getChatMessagesNamespace(), conversationId, messageId);
  } catch { /* socket layer absent */ }

  return { ok: true, message };
};

/**
 * Posting policy for a member. Returns a refusal message or null.
 * Announcement groups (`settings.onlyAdminsCanPost`) accept posts from the
 * owner and admins only.
 */
export const postingRefusal = (
  conversation: { type: string; settings?: { onlyAdminsCanPost?: boolean } | null },
  role: ParticipantRole | undefined,
): string | null => {
  if (conversation.type === 'system') return 'Cannot reply to system conversations';
  if (conversation.type === 'group' && conversation.settings?.onlyAdminsCanPost && role !== 'owner' && role !== 'admin') {
    return 'Only admins can post in this group';
  }
  return null;
};
