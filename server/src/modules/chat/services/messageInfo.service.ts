// ─────────────────────────────────────────────────────────────────────────────
// messageInfo.service — WhatsApp-style "message info" and sender tick state,
// computed from read cursors + membership rows (no per-message documents).
//
// Eligible recipients of a message = participants who joined at/before the
// message's createdAt, excluding the sender. Members who joined later never
// count as readers or as "not read".
//
// Index use:
//   eligible count / notRead page  { conversationId, joinedAt, _id }
//   readers page                   { conversationId, lastReadAt } on cursors,
//                                  then { conversationId, userId } membership
//                                  lookups for each batch (joined-before check)
// Paging is cursor-based ("after" token), filling each page in bounded batches
// — never a full roster scan beyond what the page needs.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose from 'mongoose';
import { ChatReadCursor, Conversation, ConversationParticipant } from '../models/chat.model.js';

type OID = mongoose.Types.ObjectId;
const oid = (v: unknown) => new mongoose.Types.ObjectId(String(v));

interface MsgRef { _id: unknown; createdAt: Date; senderId?: unknown; conversationId: unknown }

export interface InfoUser { userId: string; name: string; username: string; avatar: string | null }

const BATCH = 200;

const encode = (parts: Array<string | number>) => Buffer.from(parts.join('|')).toString('base64url');
const decode = (token: string | undefined): string[] | null => {
  if (!token) return null;
  try { return Buffer.from(token, 'base64url').toString('utf8').split('|'); } catch { return null; }
};

const loadUsers = async (ids: OID[]): Promise<Map<string, InfoUser>> => {
  if (!ids.length) return new Map();
  const UserModel = mongoose.model('User');
  const users = await UserModel.find({ _id: { $in: ids } }, { name: 1, username: 1, avatar: 1 })
    .lean<Array<{ _id: OID; name?: string; username?: string; avatar?: string }>>();
  return new Map(users.map((u) => [String(u._id), {
    userId: String(u._id), name: u.name ?? '', username: u.username ?? '', avatar: u.avatar ?? null,
  }]));
};

const eligibleFilter = (m: MsgRef) => ({
  conversationId: oid(m.conversationId),
  joinedAt: { $lte: m.createdAt },
  ...(m.senderId ? { userId: { $ne: oid(m.senderId) } } : {}),
});

/** Exact: eligible recipients and how many of them have read the message. */
export const exactCounts = async (m: MsgRef): Promise<{ totalRecipients: number; readCount: number }> => {
  const convId = oid(m.conversationId);
  const [totalRecipients, agg] = await Promise.all([
    ConversationParticipant.countDocuments(eligibleFilter(m)),
    ChatReadCursor.aggregate<{ n: number }>([
      { $match: { conversationId: convId, lastReadAt: { $gte: m.createdAt }, userId: { $exists: true, ...(m.senderId ? { $ne: oid(m.senderId) } : {}) } } },
      { $lookup: {
        from: 'conversationparticipants',
        let: { u: '$userId' },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ['$conversationId', convId] }, { $eq: ['$userId', '$$u'] }] } } },
          { $match: { joinedAt: { $lte: m.createdAt } } },
          { $project: { _id: 1 } },
        ],
        as: 'p',
      } },
      { $match: { 'p.0': { $exists: true } } },
      { $count: 'n' },
    ]),
  ]);
  return { totalRecipients, readCount: agg[0]?.n ?? 0 };
};

/** Readers, newest read first, cursor-paged. */
export const readersPage = async (m: MsgRef, limit: number, after?: string) => {
  const convId = oid(m.conversationId);
  const tok = decode(after);
  const out: Array<{ userId: OID; readAt: Date; cursorId: OID }> = [];
  let boundary: { at: Date; id: OID } | null = tok && tok.length === 2 ? { at: new Date(Number(tok[0])), id: oid(tok[1]) } : null;

  while (out.length < limit) {
    const filter: Record<string, unknown> = {
      conversationId: convId,
      lastReadAt: { $gte: m.createdAt },
      userId: { $exists: true, ...(m.senderId ? { $ne: oid(m.senderId) } : {}) },
    };
    if (boundary) filter.$or = [{ lastReadAt: { $lt: boundary.at } }, { lastReadAt: boundary.at, _id: { $lt: boundary.id } }];
    const rows = await ChatReadCursor.find(filter, { userId: 1, lastReadAt: 1 }).sort({ lastReadAt: -1, _id: -1 }).limit(BATCH).lean();
    if (!rows.length) break;
    const joined = await ConversationParticipant.find(
      { conversationId: convId, userId: { $in: rows.map((r) => r.userId as OID) }, joinedAt: { $lte: m.createdAt } },
      { userId: 1, _id: 0 },
    ).lean();
    const ok = new Set(joined.map((j) => String(j.userId)));
    for (const r of rows) {
      boundary = { at: r.lastReadAt, id: r._id as OID };
      if (ok.has(String(r.userId))) out.push({ userId: r.userId as OID, readAt: r.lastReadAt, cursorId: r._id as OID });
      if (out.length >= limit) break;
    }
    if (rows.length < BATCH) break;
  }

  const users = await loadUsers(out.map((o) => o.userId));
  const items = out.flatMap((o) => {
    const u = users.get(String(o.userId));
    return u ? [{ ...u, readAt: o.readAt }] : [];
  });
  const last = out[out.length - 1];
  return { items, nextCursor: out.length >= limit && last ? encode([last.readAt.getTime(), String(last.cursorId)]) : null };
};

/** Eligible members who have not read the message, join order, cursor-paged. */
export const notReadPage = async (m: MsgRef, limit: number, after?: string) => {
  const convId = oid(m.conversationId);
  const tok = decode(after);
  let boundary: { at: Date; id: OID } | null = tok && tok.length === 2 ? { at: new Date(Number(tok[0])), id: oid(tok[1]) } : null;
  const out: Array<{ userId: OID; joinedAt: Date; rowId: OID }> = [];

  while (out.length < limit) {
    const filter: Record<string, unknown> = eligibleFilter(m);
    if (boundary) filter.$or = [{ joinedAt: { $gt: boundary.at } }, { joinedAt: boundary.at, _id: { $gt: boundary.id } }];
    const rows = await ConversationParticipant.find(filter, { userId: 1, joinedAt: 1 }).sort({ joinedAt: 1, _id: 1 }).limit(BATCH).lean();
    if (!rows.length) break;
    const read = await ChatReadCursor.find(
      { conversationId: convId, userId: { $in: rows.map((r) => r.userId as OID) }, lastReadAt: { $gte: m.createdAt } },
      { userId: 1, _id: 0 },
    ).lean();
    const readSet = new Set(read.map((r) => String(r.userId)));
    for (const r of rows) {
      boundary = { at: r.joinedAt, id: r._id as OID };
      if (!readSet.has(String(r.userId))) out.push({ userId: r.userId as OID, joinedAt: r.joinedAt, rowId: r._id as OID });
      if (out.length >= limit) break;
    }
    if (rows.length < BATCH) break;
  }

  const users = await loadUsers(out.map((o) => o.userId));
  const items = out.flatMap((o) => users.get(String(o.userId)) ?? []);
  const last = out[out.length - 1];
  return { items, nextCursor: out.length >= limit && last ? encode([last.joinedAt.getTime(), String(last.rowId)]) : null };
};

/**
 * Sender tick state for a page of OWN messages: { readCount, readByAll },
 * exact (joined-after members excluded) via `exactCounts`. Work per message
 * is bounded by its reader count; pages are small and run 8 at a time.
 */
export const tickStates = async (
  conversationId: unknown,
  messages: ReadonlyArray<{ _id: unknown; createdAt: Date; senderId?: unknown }>,
): Promise<Map<string, { readCount: number; readByAll: boolean }>> => {
  const out = new Map<string, { readCount: number; readByAll: boolean }>();
  if (messages.length === 0) return out;

  // Guest-link (API) chats have one member row (the owner); the visitor is a
  // guest whose read cursor carries `guestId`, not `userId`, so the member
  // count above would see no recipient for the owner's messages and never
  // count the guest's reads. There are exactly two sides: a message is read
  // once the OTHER side's cursor reaches it.
  const conv = await Conversation.findById(oid(conversationId), { type: 1 }).lean<{ type?: string }>();
  if (conv?.type === 'api') {
    const latest = await Promise.all([
      ChatReadCursor.findOne({ conversationId: oid(conversationId), guestId: { $type: 'string' } }, { lastReadAt: 1 }).sort({ lastReadAt: -1 }).lean(),
      ChatReadCursor.findOne({ conversationId: oid(conversationId), userId: { $type: 'objectId' } }, { lastReadAt: 1 }).sort({ lastReadAt: -1 }).lean(),
    ]);
    const [guestReadAt, ownerReadAt] = latest.map((c) => (c?.lastReadAt ? new Date(c.lastReadAt) : null));
    for (const m of messages) {
      // Owner's messages are read by the guest; guest messages (no senderId) by the owner side.
      const readAt = m.senderId ? guestReadAt : ownerReadAt;
      const read = !!readAt && readAt >= m.createdAt;
      out.set(String(m._id), { readCount: read ? 1 : 0, readByAll: read });
    }
    return out;
  }

  for (let i = 0; i < messages.length; i += 8) {
    await Promise.all(messages.slice(i, i + 8).map(async (m) => {
      const { totalRecipients, readCount } = await exactCounts({ ...m, conversationId });
      out.set(String(m._id), { readCount, readByAll: totalRecipients > 0 && readCount >= totalRecipients });
    }));
  }
  return out;
};
