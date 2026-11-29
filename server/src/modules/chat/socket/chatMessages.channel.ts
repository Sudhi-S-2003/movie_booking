import type { Namespace } from 'socket.io';
import { z } from 'zod';
import mongoose from 'mongoose';
import { ChatMessage } from '../models/chat.model.js';
import { tickStates } from '../services/messageInfo.service.js';
import { isParticipant } from '../services/conversationParticipants.service.js';
import { onEvent, objectId, allow, deny, LIMITS } from '../../../socket/guards.js';
import { rooms, type SocketData } from '../../../socket/events.js';

/**
 * Chat / Messages channel — per-conversation room `conv:<conversationId>`.
 *
 * Handshake: signed-in user, or guest holding a signed chat link (scoped to
 * exactly one conversation). Identity in relayed events (typing) comes from
 * `socket.data`, never from the payload.
 *
 * Joins are authorised (participant row / guest link); removal from the
 * conversation drops the user's sockets from the room (chatFanout.leaveListRoom).
 */
const convPayload = z.object({ conversationId: objectId });

export const canJoinConversation = async (data: SocketData, conversationId: string): Promise<boolean> => {
  if (data.allowedConversationId === conversationId) return true; // guest link (or user holding one)
  if (!data.userId) return false;
  return isParticipant(conversationId, data.userId);
};

export const registerChatMessagesHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const data = socket.data as SocketData;
    const inRoom = (conversationId: string) => socket.rooms.has(rooms.conversation(conversationId));

    onEvent(socket, 'join_conversation', objectId, async (conversationId, ack) => {
      if (!(await canJoinConversation(data, conversationId))) return deny(ack, 'FORBIDDEN');
      if (!socket.connected) return;
      await socket.join(rooms.conversation(conversationId));
      allow(ack);
    }, LIMITS.join);

    onEvent(socket, 'leave_conversation', objectId, async (conversationId) => {
      await socket.leave(rooms.conversation(conversationId));
    }, LIMITS.join);

    // Typing is relayed only to rooms this socket has actually joined.
    onEvent(socket, 'typing', convPayload, ({ conversationId }) => {
      if (!inRoom(conversationId)) return;
      socket.to(rooms.conversation(conversationId)).emit('user_typing', {
        conversationId, userId: data.userId, name: data.userName,
      });
    }, LIMITS.typing);

    onEvent(socket, 'stop_typing', convPayload, ({ conversationId }) => {
      if (!inRoom(conversationId)) return;
      socket.to(rooms.conversation(conversationId)).emit('user_stop_typing', { conversationId, userId: data.userId });
    }, LIMITS.typing);
  });
};

/** Minimal shape required to emit a chat message over the wire. */
interface WireMessage {
  _id:            unknown;
  conversationId: unknown;
  senderId?:      unknown;
  senderName:     string;
  contentType:    string;
  text:           string;
  attachments:    unknown[];
  emoji?:         string;
  contact?:       { name?: string; phone: string; countryCode: string };
  location?:      { lat: number; lng: number; label?: string };
  isSystem:       boolean;
  createdAt:      unknown;
  [key: string]:  unknown;
}

/** New message — broadcast to everyone in the conversation room. */
export const emitNewMessage = (namespace: Namespace, conversationId: string, message: WireMessage) => {
  namespace.to(rooms.conversation(conversationId)).emit('new_message', message);
};

/** Read receipts — sender's UI flips ticks from sent → read for a specific set of messages. */
export const emitChatReceipts = (
  namespace: Namespace,
  conversationId: string,
  payload: {
    userId?:          string | undefined;
    externalUserName?: string | undefined;
    /** Signed-link guest key (additive; pairs with externalUserName). */
    guestId?:         string | undefined;
    messageIds:       string[];
    readAt:           string;
    /** Reader's cursor after this read: every message at/before it is read by them. */
    lastReadAt?:        string | null;
    lastReadMessageId?: string | null;
  },
) => {
  // Live group ticks: attach exact { readCount, readByAll } for the (≤50 most
  // recent) messages this read covered, so senders update without refetching.
  // Bounded + index-backed (messageInfo.tickStates); best-effort — on failure
  // the receipt still goes out without `ticks`.
  const ids = payload.messageIds.slice(-RECEIPT_TICKS_MAX).filter((id) => mongoose.isValidObjectId(id));
  void ChatMessage.find({ _id: { $in: ids }, conversationId }, { createdAt: 1, senderId: 1 })
    .lean()
    .then((msgs) => tickStates(conversationId, msgs.map((m) => ({ _id: m._id, createdAt: m.createdAt as Date, senderId: m.senderId }))))
    .then((t) => Object.fromEntries(t), () => undefined)
    .then((ticks) => {
      namespace.to(rooms.conversation(conversationId)).emit('receipts_update', { conversationId, ...payload, ...(ticks ? { ticks } : {}) });
    });
};
const RECEIPT_TICKS_MAX = 50;

/** Message deleted */
export const emitMessageDeleted = (
  namespace: Namespace,
  conversationId: string,
  messageId: string,
) => {
  namespace.to(rooms.conversation(conversationId)).emit('message_deleted', { conversationId, messageId });
};
