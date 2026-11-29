// ─────────────────────────────────────────────────────────────────────────────
// Shared helpers used by multiple chat HTTP handlers.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose from 'mongoose';
import type { ChatMessageDoc } from './models/chat.model.js';
import { getReadStatusForMessages } from './services/chatReadCursor.service.js';
import { emitNewConversationTo } from './services/chatFanout.service.js';
import { tickStates } from './services/messageInfo.service.js';

/** Lean representation of a `ChatMessageDoc` after `.lean()`. */
type LeanChatMessage = mongoose.FlattenMaps<ChatMessageDoc> & {
  _id: mongoose.Types.ObjectId;
};

type DeliveryStatus = 'sent' | 'read';

interface DecoratedChatMessage extends LeanChatMessage {
  isYou:          boolean;
  deliveryStatus?: DeliveryStatus;
  readCount?:      number;
  readByAll?:      boolean;
}

interface ViewerIdentity {
  userId?:           string;
  /** Signed-link guest (matches ChatMessage.senderGuestId). */
  guestId?:          string;
}

/**
 * Decorate a page of messages with `isYou` and (for own messages)
 * `deliveryStatus`. Status comes from read cursors: 'read' iff some OTHER
 * reader's cursor is at/after the message — one indexed query per page.
 */
export const decorateMessages = async (
  messages: LeanChatMessage[],
  viewer: ViewerIdentity,
): Promise<DecoratedChatMessage[]> => {
  if (messages.length === 0) return [];

  const isOwnMessage = (m: LeanChatMessage): boolean => {
    if (viewer.userId) return m.senderId?.toString() === viewer.userId;
    if (viewer.guestId) return !m.senderId && m.senderGuestId === viewer.guestId;
    return false;
  };

  const own = messages.filter(isOwnMessage);
  const statusMap = own.length > 0
    ? await getReadStatusForMessages(
        String(messages[0]!.conversationId),
        own.map((m) => ({ _id: m._id, createdAt: m.createdAt as Date })),
        viewer,
      )
    : new Map<string, DeliveryStatus>();
  // Group-aware ticks: grey ✓✓ when readCount > 0, blue when readByAll.
  const ticks = own.length > 0
    ? await tickStates(messages[0]!.conversationId, own.map((m) => ({ _id: m._id, createdAt: m.createdAt as Date, senderId: m.senderId })))
    : new Map<string, { readCount: number; readByAll: boolean }>();

  return messages.map((m) => {
    const isYou = isOwnMessage(m);
    return isYou
      ? {
          ...m, forwarded: !!m.forwarded, isYou,
          deliveryStatus: statusMap.get(m._id.toString()) ?? 'sent',
          readCount: ticks.get(m._id.toString())?.readCount ?? 0,
          readByAll: ticks.get(m._id.toString())?.readByAll ?? false,
        }
      : { ...m, forwarded: !!m.forwarded, isYou };
  });
};

/**
 * Emit `new_conversation` to every participant except the creator (who has
 * it from the HTTP response). Batched multi-room emits, no per-user loop.
 */
export const broadcastNewConversation = (
  participantIds: ReadonlyArray<string>,
  creatorIdStr:   string,
  payload:        object,
): void => {
  emitNewConversationTo(participantIds.filter((p) => p !== creatorIdStr), payload);
};
