import type { Namespace } from 'socket.io';
import mongoose from 'mongoose';
import { ConversationParticipant } from '../models/chat.model.js';
import { listRoom } from '../services/chatFanout.service.js';
import { rooms } from '../../../socket/events.js';

/**
 * Chat / List channel — user-scoped conversation list events.
 *
 * Signed-in users only (handshake in socket/index.ts). Rooms:
 *   • `user:<userId>`          — auto-joined; personal events
 *   • `clist:<conversationId>` — one per conversation the user belongs to,
 *     joined here on connect and kept in sync on membership changes by
 *     chatFanout.service. Message activity is emitted ONCE per conversation
 *     to this room instead of looping over every member.
 * No client → server events: rooms are derived from server-side membership.
 */

/** Upper bound of list rooms joined per socket (pathological accounts). */
const MAX_LIST_ROOMS = 5000;

export const registerChatListHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const userId = socket.data.userId as string | null;
    if (userId && mongoose.isValidObjectId(userId)) {
      // IXSCAN on { userId }; ids only.
      ConversationParticipant.find({ userId: new mongoose.Types.ObjectId(userId) }, { conversationId: 1, _id: 0 })
        .limit(MAX_LIST_ROOMS)
        .lean()
        .then((rows) => {
          if (socket.connected && rows.length) socket.join(rows.map((r) => listRoom(String(r.conversationId))));
        })
        .catch((err) => console.error('[CHAT-LIST] room join failed:', err));
    }
  });
};
/** Badge update for a specific conversation (personal: own read on another device). */
export const emitChatUnreadChanged = (
  namespace: Namespace,
  userId: string,
  payload: { conversationId: string; count: number; lastReadMessageId?: string | null },
) => {
  namespace.to(rooms.user(userId)).emit('unread_changed', payload);
};

/** Conversation list item changed, for one user. Prefer chatFanout.emitListActivity for message activity. */
export const emitConversationUpdated = (
  namespace: Namespace,
  userId: string,
  payload: {
    conversationId:    string;
    lastMessageAt?:    string;
    lastMessageText?:  string;
    lastMessageSender?: string;
    messageCount?:     number;
  },
) => {
  namespace.to(rooms.user(userId)).emit('conversation_updated', payload);
};

/**
 * Minimal shape of a conversation item emitted to the list channel. The
 * `participants` field is a capped preview projected from
 * ConversationParticipant at emit time (never stored on the conversation).
 */
interface WireConversation {
  _id:                unknown;
  type:               string;
  participants?:      unknown[];
  messageCount:       number;
  isActive:           boolean;
  [key: string]:      unknown;
}

/** A new conversation was created that includes this user. */
export const emitNewConversation = (
  namespace: Namespace,
  userId: string,
  conversation: WireConversation,
) => {
  namespace.to(rooms.user(userId)).emit('new_conversation', conversation);
};
