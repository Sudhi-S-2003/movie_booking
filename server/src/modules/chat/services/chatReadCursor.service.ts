// ─────────────────────────────────────────────────────────────────────────────
// chatReadCursor.service
//
// Cursor-only read state. One `ChatReadCursor` row per (conversation, reader)
// — a registered user (`userId`) or a signed-URL guest (`externalUserName`).
// Replaces the old per-message `MessageRead` collection, whose write volume
// was O(messages × members) and could not survive large groups.
//
//   my unread        messages with createdAt > my lastReadAt (capped count)
//   'read' tick      some OTHER reader's lastReadAt >= message.createdAt
//   seen-by          count of cursors with lastReadAt >= message.createdAt
//                    (+ first N names on demand); direct chats → boolean
//
// All writes are monotonic (`lastReadAt` only moves forward) and idempotent.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose from 'mongoose';
import { ChatMessage, ChatReadCursor } from '../models/chat.model.js';

export interface ReaderIdentity {
  userId?:           string;
  /** Signed-link guest key (conversation.externalUser.guestId). */
  guestId?:          string;
  /**
   * Guest display name. Used as the key only for legacy callers without a
   * guestId; with a guestId it is just stored for "seen by" display.
   */
  externalUserName?: string;
}

type IdLike = mongoose.Types.ObjectId | string;
const oid = (v: IdLike) => (typeof v === 'string' ? new mongoose.Types.ObjectId(v) : v);

const identityFilter = (identity: ReaderIdentity): Record<string, unknown> | null => {
  if (identity.userId) return { userId: new mongoose.Types.ObjectId(identity.userId) };
  if (identity.guestId) return { guestId: identity.guestId };
  if (identity.externalUserName) return { externalUserName: identity.externalUserName };
  return null;
};

/** Filter for "every reader except this identity" (guests lack userId, so $ne matches them). */
const othersFilter = (identity: ReaderIdentity): Record<string, unknown> => {
  if (identity.userId) return { userId: { $ne: new mongoose.Types.ObjectId(identity.userId) } };
  if (identity.guestId) return { guestId: { $ne: identity.guestId } };
  if (identity.externalUserName) return { externalUserName: { $ne: identity.externalUserName } };
  return {};
};

const pickIdentity = (a: ReaderIdentity): ReaderIdentity => ({
  ...(a.userId && { userId: a.userId }),
  ...(a.guestId && { guestId: a.guestId }),
  ...(a.externalUserName && { externalUserName: a.externalUserName }),
});

/**
 * Advance a reader's cursor to (`lastReadAt`, `lastReadMessageId`).
 * Monotonic — no-op when the stored cursor is already at/after it.
 * Returns the previous `lastReadAt` (null when no cursor existed) and
 * whether the cursor moved.
 */
export const advanceCursorTo = async (args: ReaderIdentity & {
  conversationId:     string;
  lastReadAt:         Date;
  lastReadMessageId?: mongoose.Types.ObjectId;
}): Promise<{ moved: boolean; previous: Date | null }> => {
  const ident = identityFilter(pickIdentity(args));
  if (!ident) return { moved: false, previous: null };
  const filter = { conversationId: new mongoose.Types.ObjectId(args.conversationId), ...ident };
  // Guest cursors keyed by guestId also keep the display name for "seen by".
  const insertExtra = !args.userId && args.guestId && args.externalUserName ? { externalUserName: args.externalUserName } : {};

  try {
    const before = await ChatReadCursor.findOneAndUpdate(
      { ...filter, lastReadAt: { $lt: args.lastReadAt } },
      {
        $set: {
          lastReadAt: args.lastReadAt,
          ...(args.lastReadMessageId && { lastReadMessageId: args.lastReadMessageId }),
        },
      },
      { returnDocument: 'before', projection: { lastReadAt: 1 } },
    ).lean();
    if (before) return { moved: true, previous: before.lastReadAt };

    // Either no cursor yet, or it is already ahead. Insert-if-absent.
    const res = await ChatReadCursor.updateOne(
      filter,
      {
        $setOnInsert: {
          ...filter,
          ...insertExtra,
          lastReadAt: args.lastReadAt,
          ...(args.lastReadMessageId && { lastReadMessageId: args.lastReadMessageId }),
        },
      },
      { upsert: true },
    );
    return { moved: res.upsertedCount > 0, previous: null };
  } catch (err: unknown) {
    // Concurrent first-insert race: the other writer won; fine.
    if (err && typeof err === 'object' && (err as { code?: number }).code === 11000) return { moved: false, previous: null };
    throw err;
  }
};

/** Sender's own cursor jumps to the message they just sent. */
export const markSentMessageRead = async (args: ReaderIdentity & {
  conversationId:   string;
  messageId:        mongoose.Types.ObjectId | string;
  messageCreatedAt: Date;
}): Promise<void> => {
  await advanceCursorTo({
    conversationId: args.conversationId,
    ...pickIdentity(args),
    lastReadAt: args.messageCreatedAt,
    lastReadMessageId: oid(args.messageId),
  });
};

/**
 * Mark a batch of visible messages read: advance the cursor to the newest of
 * them and report which of the supplied ids became newly read (createdAt
 * after the previous cursor). One read + one write regardless of batch size.
 *
 * `markedIds` keeps the old REST/socket contract (`markedIds`,
 * `receipts_update.messageIds`) so existing clients keep flipping ticks.
 */
export const markReadUpTo = async (args: {
  conversationId: string;
  messageIds:     string[];
  identity:       ReaderIdentity;
}): Promise<{ markedIds: string[]; lastReadAt: Date | null; lastReadMessageId: string | null }> => {
  const ids = args.messageIds
    .filter((x) => typeof x === 'string' && mongoose.isValidObjectId(x))
    .slice(0, 200)
    .map((x) => new mongoose.Types.ObjectId(x));
  if (ids.length === 0) return { markedIds: [], lastReadAt: null, lastReadMessageId: null };

  const convObjId = new mongoose.Types.ObjectId(args.conversationId);
  // Scope to the conversation so a caller cannot advance using foreign ids.
  const msgs = await ChatMessage.find({ _id: { $in: ids }, conversationId: convObjId }, { createdAt: 1 }).lean();
  if (msgs.length === 0) return { markedIds: [], lastReadAt: null, lastReadMessageId: null };

  let newest = msgs[0]!;
  for (const m of msgs) if (m.createdAt > newest.createdAt) newest = m;

  const { moved, previous } = await advanceCursorTo({
    conversationId: args.conversationId,
    ...pickIdentity(args.identity),
    lastReadAt: newest.createdAt,
    lastReadMessageId: newest._id as mongoose.Types.ObjectId,
  });
  if (!moved) return { markedIds: [], lastReadAt: null, lastReadMessageId: null };

  const markedIds = msgs
    .filter((m) => previous === null || m.createdAt > previous)
    .map((m) => String(m._id));
  return { markedIds, lastReadAt: newest.createdAt, lastReadMessageId: String(newest._id) };
};

/**
 * Newest `lastReadAt` among readers other than `viewer` — the single value
 * that decides every own-message tick on a page. IXSCAN on
 * { conversationId, lastReadAt: -1 }; stops at the first non-viewer cursor.
 */
export const othersHighWaterMark = async (conversationId: IdLike, viewer: ReaderIdentity): Promise<Date | null> => {
  const row = await ChatReadCursor.findOne(
    { conversationId: oid(conversationId), ...othersFilter(viewer) },
    { lastReadAt: 1, _id: 0 },
  ).sort({ lastReadAt: -1 }).lean();
  return row?.lastReadAt ?? null;
};

/**
 * 'sent' | 'read' per own message, computed from cursors (one query).
 * read ⇔ some other reader's cursor is at/after the message.
 */
export const getReadStatusForMessages = async (
  conversationId: IdLike,
  messages: ReadonlyArray<{ _id: unknown; createdAt: Date }>,
  viewer: ReaderIdentity,
): Promise<Map<string, 'sent' | 'read'>> => {
  const out = new Map<string, 'sent' | 'read'>();
  if (messages.length === 0) return out;
  const hwm = await othersHighWaterMark(conversationId, viewer);
  for (const m of messages) out.set(String(m._id), hwm && hwm >= m.createdAt ? 'read' : 'sent');
  return out;
};

/**
 * "Seen by" for one message. Counts cursors at/after the message, excluding
 * the sender. Optional first-N reader names (oldest readers first).
 */
export const seenBy = async (args: {
  conversationId: string;
  message: { _id: unknown; createdAt: Date; senderId?: unknown; senderName?: string; senderGuestId?: string | null };
  names?: number;
}): Promise<{ count: number; readers: Array<{ userId?: string; name: string; readAt: Date }> }> => {
  const filter: Record<string, unknown> = {
    conversationId: new mongoose.Types.ObjectId(args.conversationId),
    lastReadAt: { $gte: args.message.createdAt },
  };
  if (args.message.senderId) filter.userId = { $ne: oid(String(args.message.senderId)) };
  else if (args.message.senderGuestId) filter.guestId = { $ne: args.message.senderGuestId };
  else if (args.message.senderName) filter.externalUserName = { $ne: args.message.senderName };

  const n = Math.max(0, Math.min(args.names ?? 0, 50));
  const [count, rows] = await Promise.all([
    ChatReadCursor.countDocuments(filter),
    n > 0
      ? ChatReadCursor.find(filter, { userId: 1, externalUserName: 1, lastReadAt: 1, _id: 0 }).sort({ lastReadAt: -1 }).limit(n).lean()
      : Promise.resolve([]),
  ]);

  let readers: Array<{ userId?: string; name: string; readAt: Date }> = [];
  if (rows.length) {
    const userIds = rows.map((r) => r.userId).filter(Boolean) as mongoose.Types.ObjectId[];
    const UserModel = mongoose.model('User');
    const users = userIds.length
      ? await UserModel.find({ _id: { $in: userIds } }, { name: 1 }).lean<Array<{ _id: mongoose.Types.ObjectId; name: string }>>()
      : [];
    const nameById = new Map(users.map((u) => [String(u._id), u.name]));
    readers = rows.map((r) => (r.userId
      ? { userId: String(r.userId), name: nameById.get(String(r.userId)) ?? 'Unknown', readAt: r.lastReadAt }
      : { name: r.externalUserName ?? 'Guest', readAt: r.lastReadAt }));
  }
  return { count, readers };
};
