// ─────────────────────────────────────────────────────────────────────────────
// conversationParticipants.service
//
// Single source of truth for chat membership: the `ConversationParticipant`
// collection (one doc per member). The legacy embedded
// `Conversation.participants` array is neither read nor written anywhere.
//
// Every membership mutation runs in a MongoDB transaction together with the
// `$inc` of the denormalized `Conversation.participantCount`, so the counter
// is exact and the group-size cap cannot be raced past. Post-commit side
// effects (socket list-room joins, outgoing webhooks) are fired from here so
// every caller (REST add, invites, join requests, system DMs) gets them.
//
// Roles: owner | admin | member.
//   • owner / admin may add members, promote member → admin, change settings
//   • owner may demote admins, remove anyone, transfer ownership
//   • admin may remove plain members only
//   • anyone may leave; when the owner leaves, ownership passes to the oldest
//     admin, else the oldest member (index-backed lookup)
// ─────────────────────────────────────────────────────────────────────────────

import mongoose from 'mongoose';
import {
  Conversation,
  ConversationParticipant,
  ChatReadCursor,
  ROLE_RANK,
  type ParticipantRole,
} from '../models/chat.model.js';
import { withTransaction } from '../../../db/transaction.js';
import ApiError from '../../../core/http/ApiError.js';
import { Errors } from '../../../core/http/errors.js';
import { env } from '../../../env.js';
import { buildPageEnvelope } from '../../../utils/pagination.js';
import type { PageParams, PageEnvelope } from '../../../utils/pagination.js';
import { joinListRoom, leaveListRoom } from './chatFanout.service.js';
import { publishWebhookEvent } from '../../webhooks/webhook.publisher.js';

type IdLike = mongoose.Types.ObjectId | string;

const toObjectId = (v: IdLike) => new mongoose.Types.ObjectId(String(v));

const isDuplicateKeyError = (err: unknown): boolean =>
  !!err && typeof err === 'object' && (err as { code?: number }).code === 11000;

/** Effective member cap for a group: min(per-group setting, env cap). */
export const maxMembersFor = (conv: { settings?: { maxMembers?: number | undefined } | null | undefined } | null | undefined): number => {
  const own = conv?.settings?.maxMembers;
  return typeof own === 'number' && own > 0 ? Math.min(own, env.CHAT_MAX_GROUP_MEMBERS) : env.CHAT_MAX_GROUP_MEMBERS;
};

export const groupFullError = (max: number) =>
  new ApiError(409, `This group is full (max ${max} members)`, 'GROUP_FULL', { maxMembers: max });

/** Lowercase name/username snapshot for anchored-prefix member search. */
const searchKeysFor = (u: { name?: string; username?: string } | undefined): string[] | undefined => {
  if (!u) return undefined;
  const keys = [u.name, u.username]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());
  return keys.length ? [...new Set(keys)] : undefined;
};

// ── Writes ──────────────────────────────────────────────────────────────────

interface SyncParticipantsOpts {
  /** Creator of the conversation — gets `role: 'owner'` on insert. */
  creatorId?: IdLike;
  /** User who added these members — stored on new rows only. */
  addedBy?:   IdLike;
  /** Skip the member.added webhook (e.g. initial members of a new conversation). */
  silent?:    boolean;
  /**
   * Runs inside the membership transaction after the rows are inserted and
   * the cap check passed, with the ids actually added. Throwing aborts the
   * whole add (e.g. atomically consuming an invite use).
   */
  beforeCommit?: (session: mongoose.ClientSession, added: string[]) => Promise<void>;
}

/**
 * Idempotently insert a participant row for every (conversationId, userId),
 * atomically bumping `participantCount` by the number of rows actually
 * inserted. For groups the cap is enforced inside the same transaction
 * (conditional `$inc`), so concurrent adds cannot overshoot it.
 *
 * Existing rows are untouched — an owner is never demoted on re-add.
 * Returns the userIds that were newly added.
 */
export const syncParticipants = async (
  conversationId: IdLike,
  userIds:        ReadonlyArray<IdLike>,
  opts: SyncParticipantsOpts = {},
): Promise<{ added: string[] }> => {
  const unique = [...new Set(userIds.map(String))].filter((id) => mongoose.isValidObjectId(id));
  if (unique.length === 0) return { added: [] };

  const convId     = toObjectId(conversationId);
  const creatorStr = opts.creatorId ? String(opts.creatorId) : null;
  const addedById  = opts.addedBy   ? toObjectId(opts.addedBy) : null;

  // Display snapshot for search — one query, outside the transaction.
  const UserModel = mongoose.model('User');
  const users = await UserModel.find(
    { _id: { $in: unique.map(toObjectId) } },
    { name: 1, username: 1 },
  ).lean<Array<{ _id: mongoose.Types.ObjectId; name?: string; username?: string }>>();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  const added = await withTransaction(async (session) => {
    const conv = await Conversation.findById(convId, { type: 1, settings: 1 }).session(session).lean();
    if (!conv) throw Errors.notFound('Conversation');

    const now = new Date();
    const ops = unique.map((uid) => {
      const role: ParticipantRole = creatorStr !== null && uid === creatorStr ? 'owner' : 'member';
      const searchKeys = searchKeysFor(userById.get(uid));
      return {
        updateOne: {
          filter: { conversationId: convId, userId: toObjectId(uid) },
          update: {
            $setOnInsert: {
              conversationId: convId,
              userId:         toObjectId(uid),
              role,
              roleRank:       ROLE_RANK[role],
              ...(searchKeys && { searchKeys }),
              mutedUntil:     null,
              ...(addedById && { addedBy: addedById }),
              joinedAt:       now,
            },
          },
          upsert: true,
        },
      };
    });

    const result = await ConversationParticipant.bulkWrite(ops as any, { ordered: true, session });
    const insertedIdx = Object.keys(result.upsertedIds ?? {}).map(Number);
    const n = insertedIdx.length;
    if (n === 0) {
      if (opts.beforeCommit) await opts.beforeCommit(session, []);
      return [] as string[];
    }

    const max = maxMembersFor(conv);
    const filter: Record<string, unknown> = { _id: convId };
    // Conditional increment = the cap check. A failure aborts the inserts too.
    if (conv.type === 'group') filter.participantCount = { $lte: max - n };
    const upd = await Conversation.updateOne(filter, { $inc: { participantCount: n } }, { session });
    if (upd.matchedCount === 0) throw groupFullError(max);

    const addedIds = insertedIdx.map((i) => unique[i]!);
    if (opts.beforeCommit) await opts.beforeCommit(session, addedIds);
    return addedIds;
  });

  if (added.length > 0) {
    joinListRoom(added, String(convId));
    if (!opts.silent) {
      for (const uid of added) {
        publishWebhookEvent('member.added', { kind: 'conversation', conversationId: String(convId) }, {
          conversationId: String(convId),
          userId: uid,
          addedBy: addedById ? String(addedById) : null,
        });
      }
    }
  }
  return { added };
};

/**
 * Remove one member (leave or kick). Transactional with the count decrement,
 * the member's read cursor delete and — if the owner left — the ownership
 * hand-off to the oldest admin, else the oldest member.
 */
export const removeParticipantRow = async (
  conversationId: IdLike,
  userId:         IdLike,
  opts: { removedBy?: IdLike } = {},
): Promise<{ removed: boolean; newOwnerId: string | null; remaining: number }> => {
  const convId = toObjectId(conversationId);
  const uid    = toObjectId(userId);

  const out = await withTransaction(async (session) => {
    const row = await ConversationParticipant.findOneAndDelete(
      { conversationId: convId, userId: uid },
      { session },
    ).lean();
    if (!row) {
      const c = await Conversation.findById(convId, { participantCount: 1 }).session(session).lean();
      return { removed: false, newOwnerId: null, remaining: c?.participantCount ?? 0 };
    }

    await ChatReadCursor.deleteOne({ conversationId: convId, userId: uid }, { session });
    const conv = await Conversation.findOneAndUpdate(
      { _id: convId },
      { $inc: { participantCount: -1 } },
      { session, returnDocument: 'after', projection: { participantCount: 1 } },
    ).lean();

    let newOwnerId: string | null = null;
    if (row.role === 'owner') {
      // Oldest admin, else oldest member — IXSCAN on {conversationId, roleRank, joinedAt}.
      const heir = await ConversationParticipant.findOne(
        { conversationId: convId },
        { userId: 1 },
        { session },
      ).sort({ roleRank: 1, joinedAt: 1, _id: 1 }).lean();
      if (heir) {
        await ConversationParticipant.updateOne(
          { _id: heir._id },
          { $set: { role: 'owner', roleRank: ROLE_RANK.owner } },
          { session },
        );
        newOwnerId = String(heir.userId);
      }
    }
    return { removed: true, newOwnerId, remaining: Math.max(0, conv?.participantCount ?? 0) };
  });

  if (out.removed) {
    leaveListRoom([String(uid)], String(convId));
    publishWebhookEvent('member.removed', { kind: 'conversation', conversationId: String(convId) }, {
      conversationId: String(convId),
      userId: String(uid),
      removedBy: opts.removedBy ? String(opts.removedBy) : String(uid),
      newOwnerId: out.newOwnerId,
    });
  }
  return out;
};

/** Membership row (role, mute) or null. The authorization gate for most chat routes. */
export const getMembership = async (conversationId: IdLike, userId: IdLike) => {
  if (!mongoose.isValidObjectId(String(conversationId)) || !mongoose.isValidObjectId(String(userId))) return null;
  return ConversationParticipant.findOne(
    { conversationId: toObjectId(conversationId), userId: toObjectId(userId) },
    { role: 1, mutedUntil: 1, joinedAt: 1 },
  ).lean();
};

/** Membership gate. Returns `true` if the user has a row for this conversation. */
export const isParticipant = async (conversationId: IdLike, userId: IdLike): Promise<boolean> => {
  if (!mongoose.isValidObjectId(String(conversationId))) return false;
  const exists = await ConversationParticipant.exists({
    conversationId: toObjectId(conversationId),
    userId:         toObjectId(userId),
  });
  return exists !== null;
};

export const isManagerRole = (role: string | undefined): boolean => role === 'owner' || role === 'admin';

/**
 * Can `actorRole` remove a member holding `targetRole`?
 * owner → anyone; admin → plain members only; member → nobody (self-leave
 * is handled separately).
 */
export const canRemove = (actorRole: ParticipantRole, targetRole: ParticipantRole): boolean =>
  actorRole === 'owner' || (actorRole === 'admin' && targetRole === 'member');

/**
 * Change a member's role. 'owner' means ownership transfer (actor must be
 * the owner; actor becomes admin). Promotion to admin: owner or admin.
 * Demotion admin → member: owner only.
 */
export const changeMemberRole = async (args: {
  conversationId: IdLike;
  actorId:        IdLike;
  targetId:       IdLike;
  role:           ParticipantRole;
}): Promise<void> => {
  const convId   = toObjectId(args.conversationId);
  const actorId  = toObjectId(args.actorId);
  const targetId = toObjectId(args.targetId);

  await withTransaction(async (session) => {
    const [actor, target] = await Promise.all([
      ConversationParticipant.findOne({ conversationId: convId, userId: actorId }).session(session).lean(),
      ConversationParticipant.findOne({ conversationId: convId, userId: targetId }).session(session).lean(),
    ]);
    if (!actor) throw Errors.notFound('Conversation');
    if (!target) throw Errors.notFound('Member');
    if (target.role === args.role) return;

    if (args.role === 'owner') {
      if (actor.role !== 'owner') throw Errors.forbidden('Only the owner can transfer ownership');
      await ConversationParticipant.updateOne({ _id: actor._id }, { $set: { role: 'admin', roleRank: ROLE_RANK.admin } }, { session });
      await ConversationParticipant.updateOne({ _id: target._id }, { $set: { role: 'owner', roleRank: ROLE_RANK.owner } }, { session });
      return;
    }
    if (target.role === 'owner') throw Errors.forbidden('Transfer ownership before changing the owner\'s role');
    if (args.role === 'admin' && !isManagerRole(actor.role)) throw Errors.forbidden('Only owners and admins can promote members');
    if (args.role === 'member' && actor.role !== 'owner') throw Errors.forbidden('Only the owner can demote admins');

    await ConversationParticipant.updateOne(
      { _id: target._id },
      { $set: { role: args.role, roleRank: ROLE_RANK[args.role] } },
      { session },
    );
  });
};

/** Set / clear the caller's mute. `until` null = unmute. */
export const setMute = async (conversationId: IdLike, userId: IdLike, until: Date | null): Promise<boolean> => {
  const res = await ConversationParticipant.updateOne(
    { conversationId: toObjectId(conversationId), userId: toObjectId(userId) },
    { $set: { mutedUntil: until } },
  );
  return res.matchedCount > 0;
};

/**
 * Recompute `participantCount` from the authoritative collection. Not used on
 * hot paths (those `$inc` transactionally); kept for the migration / repair.
 */
export const recountParticipants = async (conversationId: IdLike): Promise<number> => {
  const convId = toObjectId(conversationId);
  const count = await ConversationParticipant.countDocuments({ conversationId: convId });
  await Conversation.updateOne({ _id: convId }, { $set: { participantCount: count } });
  return count;
};

/** Refresh the search snapshot after a user renames themselves. Best-effort. */
export const refreshMemberSearchKeys = async (userId: IdLike, user: { name?: string; username?: string }) => {
  const keys = searchKeysFor(user);
  if (!keys) return;
  await ConversationParticipant.updateMany({ userId: toObjectId(userId) }, { $set: { searchKeys: keys } }).catch(() => undefined);
};

// ── Reads ───────────────────────────────────────────────────────────────────

/**
 * Stream participant userIds without buffering the roster. Kept for callers
 * that genuinely need every member (e.g. future push notifications). Socket
 * fan-out must NOT use this — see chatFanout.service.
 */
export const forEachParticipant = async (
  conversationId: IdLike,
  callback: (userId: mongoose.Types.ObjectId) => void | Promise<void>,
): Promise<void> => {
  const cursor = ConversationParticipant.find(
    { conversationId: toObjectId(conversationId) },
    { userId: 1, _id: 0 },
  ).lean().cursor({ batchSize: 500 });

  for await (const row of cursor) {
    await callback(row.userId as mongoose.Types.ObjectId);
  }
};

/**
 * Member preview cap for the `participants` field on conversation payloads.
 * Clients paginate via `GET /chat/conversations/:id/members` for the rest.
 */
const PARTICIPANT_PREVIEW_LIMIT = 50;

interface PopulatedParticipant {
  _id:      mongoose.Types.ObjectId;
  name:     string;
  username: string;
  avatar?:  string | undefined;
  role?:    ParticipantRole | undefined;
}

interface PopulateOptions {
  limit?: number;
  /** When given, adds `myRole` / `mutedUntil` for this viewer. */
  viewerId?: IdLike;
}

/**
 * Attach a capped `.participants` preview (owner → admins → join order) to
 * ONE conversation. The array is a response projection built from
 * ConversationParticipant — it is not stored anywhere. Also adds
 * `myRole` / `myMutedUntil` when a viewer is supplied (additive fields).
 */
export const populateMembers = async <T extends { _id: unknown }>(
  conversation: T,
  opts: PopulateOptions = {},
): Promise<T & { participants: PopulatedParticipant[]; myRole?: ParticipantRole | null; myMutedUntil?: Date | null }> => {
  const limit = opts.limit ?? PARTICIPANT_PREVIEW_LIMIT;
  const convId = conversation._id as mongoose.Types.ObjectId | string;

  const [rows, mine] = await Promise.all([
    ConversationParticipant.find({ conversationId: convId }, { userId: 1, role: 1, _id: 0 })
      .sort({ roleRank: 1, joinedAt: 1, _id: 1 })
      .limit(limit)
      .lean(),
    opts.viewerId ? getMembership(convId as IdLike, opts.viewerId) : Promise.resolve(undefined),
  ]);

  const userIds = rows.map((r) => r.userId as mongoose.Types.ObjectId);
  const UserModel = mongoose.model('User');
  const users = userIds.length
    ? await UserModel.find({ _id: { $in: userIds } }, { name: 1, username: 1, avatar: 1 }).lean<PopulatedParticipant[]>()
    : [];

  const userById = new Map(users.map((u) => [String(u._id), u]));
  const ordered = rows
    .map((r) => {
      const u = userById.get(String(r.userId));
      return u ? ({ ...u, role: r.role } as PopulatedParticipant) : undefined;
    })
    .filter((u): u is PopulatedParticipant => Boolean(u));

  return {
    ...conversation,
    participants: ordered,
    ...(opts.viewerId && { myRole: mine?.role ?? null, myMutedUntil: mine?.mutedUntil ?? null }),
  };
};

interface DirectPeer {
  _id:      mongoose.Types.ObjectId;
  name:     string;
  username: string;
  avatar?:  string | undefined;
}

/**
 * Enrich direct (1:1) conversation rows with the opposite participant's
 * title/avatar/peer handle; api rows get a synthesized peer. Two queries
 * per page regardless of page size.
 */
export const attachDirectPeer = async <T extends { _id: any; type: string; title?: string; avatarUrl?: string; externalUser?: { name: string; email: string } }>(
  rows: T[],
  viewerId: IdLike,
): Promise<Array<T & { peer?: DirectPeer }>> => {
  const directRows = rows.filter((r) => r.type === 'direct');
  const viewerStr = String(viewerId);

  const peerIdByConv = new Map<string, string>();
  const peerById = new Map<string, DirectPeer>();

  if (directRows.length > 0) {
    const memberships = await ConversationParticipant.find(
      { conversationId: { $in: directRows.map((r) => r._id as mongoose.Types.ObjectId | string) } },
      { conversationId: 1, userId: 1, _id: 0 },
    ).lean();

    for (const m of memberships) {
      if (String(m.userId) === viewerStr) continue;
      peerIdByConv.set(String(m.conversationId), String(m.userId));
    }

    const peerIds = Array.from(new Set(peerIdByConv.values())).map((id) => new mongoose.Types.ObjectId(id));
    const UserModel = mongoose.model('User');
    const peers = peerIds.length
      ? await UserModel.find({ _id: { $in: peerIds } }, { name: 1, username: 1, avatar: 1 }).lean<DirectPeer[]>()
      : [];
    for (const p of peers) peerById.set(String(p._id), p);
  }

  return rows.map((r) => {
    if (r.type === 'direct') {
      const peerId = peerIdByConv.get(String(r._id));
      const peer   = peerId ? peerById.get(peerId) : null;
      if (!peer) return r;
      return { ...r, title: r.title ?? peer.name, avatarUrl: r.avatarUrl ?? peer.avatar, peer };
    }
    if (r.type === 'api' && r.externalUser) {
      const peer: DirectPeer = {
        _id:      toObjectId(r._id),
        name:     r.externalUser.name,
        username: r.externalUser.email,
        avatar:   undefined,
      };
      return { ...r, title: r.title ?? peer.name, avatarUrl: r.avatarUrl ?? peer.avatar, peer };
    }
    return r;
  });
};

/** All conversationIds the user is a member of (IXSCAN on { userId }). */
export const getUserConversationIds = async (userId: IdLike): Promise<mongoose.Types.ObjectId[]> => {
  const rows = await ConversationParticipant.find(
    { userId: toObjectId(userId) },
    { conversationId: 1, _id: 0 },
  ).lean();
  return rows.map((r) => r.conversationId as mongoose.Types.ObjectId);
};

interface ListedMember {
  _id:        string;
  name:       string;
  username:   string;
  avatar:     string | undefined;
  bio:        string | undefined;
  role:       ParticipantRole;
  joinedAt:   Date;
  isCreator:  boolean;
  isYou:      boolean;
}

interface ListMembersArgs {
  conversationId: IdLike;
  currentUserId:  IdLike;
  creatorId:      IdLike | null | undefined;
  page:           PageParams;
  /** Optional anchored-prefix search over name / username. */
  q?:             string | undefined;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Paginated roster: owner → admins → members, then join time, `_id` tiebreak.
 *
 * Index use:
 *   • no search: { conversationId, roleRank, joinedAt, _id } — the $match +
 *     $sort + $skip/$limit run as one IXSCAN, then a bounded $lookup.
 *   • search:   { conversationId, searchKeys } — anchored, case-folded prefix
 *     regex = index range scan; only the matching slice is sorted in memory.
 */
export const listMembers = async ({
  conversationId,
  currentUserId,
  creatorId,
  page,
  q,
}: ListMembersArgs): Promise<{ members: ListedMember[]; pagination: PageEnvelope }> => {
  const convObjId = toObjectId(conversationId);
  const currentStr = String(currentUserId);
  const creatorStr = creatorId ? String(creatorId) : null;

  const match: Record<string, unknown> = { conversationId: convObjId };
  const term = (q ?? '').trim().toLowerCase().slice(0, 64);
  if (term) match.searchKeys = { $regex: `^${escapeRegex(term)}` };

  const [total, rows] = await Promise.all([
    term ? ConversationParticipant.countDocuments(match) : Conversation.findById(convObjId, { participantCount: 1 }).lean().then(
      // participantCount is transactional; fall back to a count for legacy docs.
      async (c) => (c && c.participantCount > 0 ? c.participantCount : ConversationParticipant.countDocuments(match)),
    ),
    ConversationParticipant.aggregate<{
      _id:      mongoose.Types.ObjectId;
      name:     string;
      username: string;
      avatar?:  string;
      bio?:     string;
      role:     ParticipantRole;
      joinedAt: Date;
    }>([
      { $match: match },
      { $sort: { roleRank: 1, joinedAt: 1, _id: 1 } },
      { $skip:  page.skip },
      { $limit: page.limit },
      {
        $lookup: {
          from:         'users',
          localField:   'userId',
          foreignField: '_id',
          as:           'user',
          pipeline: [{ $project: { name: 1, username: 1, avatar: 1, bio: 1 } }],
        },
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: '$user._id', name: '$user.name', username: '$user.username',
          avatar: '$user.avatar', bio: '$user.bio', role: 1, joinedAt: 1,
        },
      },
    ]),
  ]);

  const members: ListedMember[] = rows
    .filter((r) => r._id) // drop rows whose user was deleted
    .map((r) => {
      const idStr = r._id.toString();
      return {
        _id: idStr, name: r.name, username: r.username, avatar: r.avatar, bio: r.bio,
        role: r.role ?? 'member', joinedAt: r.joinedAt,
        isCreator: creatorStr !== null && idStr === creatorStr,
        isYou: idStr === currentStr,
      };
    });

  return { members, pagination: buildPageEnvelope(total, page) };
};

export { isDuplicateKeyError };
