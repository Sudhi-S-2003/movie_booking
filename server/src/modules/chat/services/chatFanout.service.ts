// ─────────────────────────────────────────────────────────────────────────────
// chatFanout.service
//
// Socket fan-out for the conversation LIST (sidebar) channel, designed so the
// cost of a message in a 5 000-member group is O(1) on the server:
//
//   • Every chat-list socket joins `clist:<conversationId>` for each
//     conversation its user belongs to (on connect, and on membership changes
//     via `socketsJoin` / `socketsLeave` on the user's `user:<id>` room).
//   • A new message then emits ONCE to `clist:<conversationId>`; Socket.io
//     delivers only to members that are online. No DB reads, no per-user loop.
//
// The message stream itself still goes to `conv:<id>` on the chat-messages
// namespace (sockets that have the conversation open).
//
// Every function is best-effort: the socket layer is absent in tests and in
// the worker process, and the DB write it describes has already committed.
// ─────────────────────────────────────────────────────────────────────────────

import type { Namespace } from 'socket.io';
import { getChatListNamespace, getChatMessagesNamespace } from '../../../socket/index.js';
import { rooms } from '../../../socket/events.js';

export const listRoom = rooms.chatList;
const userRoom = rooms.user;

/** Max rooms addressed per emit call (keeps a single packet header bounded). */
const ROOM_CHUNK = 500;

const ns = (): Namespace | null => {
  try {
    return getChatListNamespace();
  } catch {
    return null; // tests / worker: no socket server
  }
};

const chunks = <T>(arr: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

/** Make the list sockets of `userIds` start receiving activity for a conversation. */
export const joinListRoom = (userIds: readonly string[], conversationId: string): void => {
  const n = ns();
  if (!n || userIds.length === 0) return;
  for (const part of chunks(userIds, ROOM_CHUNK)) {
    n.in(part.map(userRoom)).socketsJoin(listRoom(conversationId));
  }
};

/** Stop list activity for users that left / were removed. */
export const leaveListRoom = (userIds: readonly string[], conversationId: string): void => {
  const n = ns();
  if (!n || userIds.length === 0) return;
  for (const part of chunks(userIds, ROOM_CHUNK)) {
    n.in(part.map(userRoom)).socketsLeave(listRoom(conversationId));
    // Also drop them from the open-thread room so a removed member stops
    // receiving messages / typing immediately.
    getChatMessagesNamespace().in(part.map(userRoom)).socketsLeave(rooms.conversation(conversationId));
  }
};

export interface ListActivityPayload {
  conversationId:     string;
  lastMessageAt?:     string;
  lastMessageText?:   string;
  lastMessageSender?: string;
  messageCount?:      number;
}

/**
 * New activity in a conversation: one `conversation_updated` + one
 * `unread_changed` (count -1 = "refetch" hint, same as before) to the
 * conversation's list room. Only online members receive it.
 */
export const emitListActivity = (payload: ListActivityPayload): void => {
  const n = ns();
  if (!n) return;
  const room = listRoom(payload.conversationId);
  n.to(room).emit('unread_changed', { conversationId: payload.conversationId, count: -1 });
  n.to(room).emit('conversation_updated', payload);
};

/** `new_conversation` to a set of users, batched into multi-room emits. */
export const emitNewConversationTo = (userIds: readonly string[], conversation: object): void => {
  const n = ns();
  if (!n || userIds.length === 0) return;
  for (const part of chunks(userIds, ROOM_CHUNK)) {
    n.to(part.map(userRoom)).emit('new_conversation', conversation);
  }
};
