// ─────────────────────────────────────────────────────────────────────────────
// chat.controller
//
// Full chat system endpoints. Conversations can be:
//   - direct  : 1-on-1 (auto-created on first message, or explicitly)
//   - group   : multi-user, titled, role-based management (owner/admin/member)
//   - system  : one-way notifications (no reply); created programmatically
//
// Membership: ConversationParticipant only (conversationParticipants.service).
// Read state: per-reader cursors only (chatReadCursor.service).
// ─────────────────────────────────────────────────────────────────────────────

import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  Conversation,
  ConversationParticipant,
  ChatMessage,
  ChatReadCursor,
} from './models/chat.model.js';
import {
  syncParticipants,
  removeParticipantRow,
  listMembers,
  isParticipant,
  getMembership,
  isManagerRole,
  canRemove,
  changeMemberRole,
  setMute,
  maxMembersFor,
  groupFullError,
  populateMembers,
  attachDirectPeer,
  getUserConversationIds,
} from './services/conversationParticipants.service.js';
import {
  createDirectConversation,
  createGroupConversation,
} from './services/conversationCreator.service.js';
import { User } from '../../models/user.model.js';
import { requireAuthUser } from '../../interfaces/auth.interface.js';
import { parsePage, buildPageEnvelope, PAGINATION } from '../../utils/pagination.js';
import { validatePublicName } from './publicName.util.js';
import {
  loadLatest,
  loadOlder,
  loadNewer,
  loadAround,
  loadWithAnchor,
} from './services/chatMessageFetch.service.js';
import { markReadUpTo, seenBy } from './services/chatReadCursor.service.js';
import {
  getChatMessagesNamespace,
  getChatListNamespace,
} from '../../socket/index.js';
import { emitChatReceipts } from './socket/chatMessages.channel.js';
import { emitChatUnreadChanged } from './socket/chatList.channel.js';
import { emitNewConversationTo } from './services/chatFanout.service.js';
import { decorateMessages, broadcastNewConversation } from './chat.helpers.js';
import { validateIncomingMessage, buildPreviewText } from './services/contentTypeValidator.js';
import * as ChatActionService from './services/chatAction.service.js';
import { publishWebhookEvent } from '../webhooks/webhook.publisher.js';
import { exactCounts, readersPage, notReadPage } from './services/messageInfo.service.js';
import { env } from '../../env.js';
import { parse } from '../../core/http/handler.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';

// ── Conversations ────────────────────────────────────────────────────────────

/**
 * GET /api/chat/conversations
 * List conversations for the authenticated user, sorted by last activity.
 *
 * Reads the user's membership rows to get candidate conversationIds, then
 * pages the Conversation collection by `lastMessageAt`. Participants on each
 * returned conversation are hydrated via a single bulk lookup.
 */
export const getConversations = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const { page, limit, skip } = parsePage(req, 20);

    const convIds = await getUserConversationIds(userId);
    if (convIds.length === 0) {
      return res.json({
        success: true,
        conversations: [],
        pagination: buildPageEnvelope(0, { page, limit, skip }),
      });
    }

    // Optional query params: q, type, sortBy, sortOrder.
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const typeParam = typeof req.query.type === 'string' ? req.query.type : '';
    const allowedTypes = ['direct', 'group', 'system', 'api', 'bot'] as const;
    const typeFilter = (allowedTypes as readonly string[]).includes(typeParam)
      ? typeParam
      : '';

    const sortByParam    = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'activity';
    const sortOrderParam = req.query.sortOrder === 'asc' ? 'asc' : 'desc';
    const sortField: Record<string, 'activity' | 'created' | 'name'> = {
      activity: 'activity', created: 'created', name: 'name',
    };
    const sortBy = sortField[sortByParam] ?? 'activity';
    const dir: 1 | -1 = sortOrderParam === 'asc' ? 1 : -1;

    const sortSpec: Record<string, 1 | -1> =
      sortBy === 'name'
        ? { title: dir, _id: dir }
        : sortBy === 'created'
          ? { createdAt: dir, _id: dir }
          : { lastMessageAt: dir, updatedAt: dir, _id: dir };

    const filter: Record<string, unknown> = { _id: { $in: convIds }, isActive: true };
    if (typeFilter) filter.type = typeFilter;
    if (q) {
      // Escape regex metachars to avoid injection / invalid-regex errors.
      const safe = escapeRegex(q.slice(0, USER_SEARCH_MAX_LEN));
      const rx = new RegExp(safe, 'i');

      // Search across four surfaces so the UX matches user expectations:
      //   1. conversation.title                     — groups, named chats
      //   2. conversation.externalUser.name/email   — guest/api conversations
      //   3. peer (registered user) name / username — direct chats whose
      //      `title` is empty and rendered from the opposite participant
      const userMatches = await User
        .find({ $or: [{ name: rx }, { username: rx }] }, { _id: 1 })
        .limit(500)
        .lean();
      const matchedUserIds = userMatches.map((u) => u._id);

      let peerConvIds: mongoose.Types.ObjectId[] = [];
      if (matchedUserIds.length > 0) {
        const peerRows = await ConversationParticipant
          .find(
            { userId: { $in: matchedUserIds }, conversationId: { $in: convIds } },
            { conversationId: 1, _id: 0 },
          )
          .lean();
        peerConvIds = peerRows.map((r) => r.conversationId as mongoose.Types.ObjectId);
      }

      filter.$or = [
        { title: rx },
        { 'externalUser.name':  rx },
        { 'externalUser.email': rx },
        ...(peerConvIds.length > 0 ? [{ _id: { $in: peerConvIds } }] : []),
      ];
    }

    const [rows, total] = await Promise.all([
      Conversation.find(filter)
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      Conversation.countDocuments(filter),
    ]);

    // For direct conversations, fill in `title` + `avatarUrl` from the
    // opposite user so the sidebar can render every row type uniformly
    // without shipping a `participants` array. Groups/system pass through.
    const conversations = await attachDirectPeer(rows, userId);

    res.json({
      success: true,
      conversations,
      pagination: buildPageEnvelope(total, { page, limit, skip }),
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * POST /api/chat/conversations
 * Create a new conversation. For `direct`, finds existing or creates one.
 * Body: { type, participantIds: string[], title?, publicName?, settings? }
 */
export const createConversation = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const { type, participantIds, title, publicName } = req.body;

    if (!type || !participantIds || !Array.isArray(participantIds)) {
      return res.status(400).json({ success: false, message: 'type and participantIds are required' });
    }

    // publicName: required + user-chosen for groups, auto-generated otherwise.
    // Uniqueness is enforced by the partial unique index (E11000 → 409).
    let groupPublicName: string | undefined;
    if (type === 'group') {
      if (publicName === undefined || publicName === null || publicName === '') {
        return res.status(400).json({ success: false, message: 'publicName is required for group conversations' });
      }
      const check = validatePublicName(String(publicName));
      if (!check.ok || !check.value) {
        return res.status(400).json({ success: false, message: check.error });
      }
      groupPublicName = check.value;
    } else if (publicName !== undefined && publicName !== null && publicName !== '') {
      return res.status(400).json({ success: false, message: 'publicName is only user-settable on group conversations' });
    }

    // Creator is always a participant.
    const allParticipants = [...new Set([String(userId), ...participantIds.map(String)])]
      .filter((id) => mongoose.isValidObjectId(id));

    if (type === 'direct') {
      if (allParticipants.length !== 2) {
        return res.status(400).json({ success: false, message: 'Direct chats need exactly 2 participants' });
      }
      const [a, b] = allParticipants as [string, string];

      const { conversation: direct, existing } = await createDirectConversation({ userA: a, userB: b, createdBy: userId });

      const populated = await populateMembers(direct, { viewerId: userId });
      if (existing) {
        return res.json({ success: true, conversation: populated, existing: true });
      }

      broadcastNewConversation(allParticipants, String(userId), populated);
      publishWebhookEvent('conversation.created', { kind: 'conversation', conversationId: String(direct._id) }, {
        conversationId: String(direct._id), type: 'direct', createdBy: String(userId), memberIds: allParticipants,
      });
      return res.status(201).json({ success: true, conversation: populated });
    }

    if (type === 'group') {
      if (allParticipants.length < 2) {
        return res.status(400).json({ success: false, message: 'Groups need at least 2 participants' });
      }
      const settings = parse(groupSettingsSchema, req.body.settings ?? {});
      const cap = maxMembersFor(settings.maxMembers !== undefined ? { settings: { maxMembers: settings.maxMembers } } : null);
      if (allParticipants.length > cap) throw groupFullError(cap);

      const result = await createGroupConversation({
        title: title || 'Group Chat',
        publicName: groupPublicName!,
        participantIds: allParticipants,
        createdBy: userId,
        settings,
      });
      if (!result.ok) {
        return res.status(409).json({ success: false, message: 'Public name is already taken' });
      }

      const populated = await populateMembers(result.conversation, { viewerId: userId });
      broadcastNewConversation(allParticipants, String(userId), populated);
      publishWebhookEvent('conversation.created', { kind: 'conversation', conversationId: String(result.conversation._id) }, {
        conversationId: String(result.conversation._id),
        type: 'group',
        title: title || 'Group Chat',
        createdBy: String(userId),
        memberCount: allParticipants.length,
      });
      return res.status(201).json({ success: true, conversation: populated });
    }

    return res.status(400).json({ success: false, message: 'Invalid conversation type' });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/** Group settings accepted on create / PATCH settings. */
const groupSettingsSchema = z.object({
  onlyAdminsCanPost: z.boolean().optional(),
  maxMembers: z.number().int().min(2).max(env.CHAT_MAX_GROUP_MEMBERS).optional(),
}).strict();

/**
 * GET /api/chat/conversations/:id
 * Single conversation with a capped `participants` preview plus the
 * caller's `myRole` / `myMutedUntil`.
 */
export const getConversation = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;

    if (!(await isParticipant(conversationId, userId))) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const conversation = await Conversation.findById(conversationId).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const populated = await populateMembers(conversation, { viewerId: userId });
    res.json({ success: true, conversation: populated });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * GET /api/chat/conversations/:id/members?page=&limit=&q=
 *
 * Paginated roster (owner → admins → members, join order). `q` is an
 * anchored, case-insensitive prefix search over name / username. Both paths
 * are index-backed (see listMembers).
 *
 * Returns: { members, pagination, conversation: { _id, type, title, createdBy,
 *            publicName, participantCount, settings, myRole } }
 */
export const getConversationMembers = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;

    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(400).json({ success: false, message: 'Invalid conversation id' });
    }

    const me = await getMembership(conversationId, userId);
    if (!me) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const conversation = await Conversation.findById(
      conversationId,
      { _id: 1, type: 1, title: 1, createdBy: 1, publicName: 1, participantCount: 1, settings: 1 },
    ).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const page = parsePage(req, 15);
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const { members, pagination } = await listMembers({
      conversationId: conversation._id as mongoose.Types.ObjectId,
      currentUserId: String(userId),
      creatorId: conversation.createdBy as mongoose.Types.ObjectId | null | undefined,
      page,
      q,
    });

    res.json({
      success: true,
      members,
      pagination,
      conversation: {
        _id: conversation._id,
        type: conversation.type,
        title: conversation.title ?? null,
        createdBy: conversation.createdBy ?? null,
        publicName: conversation.publicName ?? null,
        participantCount: conversation.participantCount,
        settings: {
          onlyAdminsCanPost: !!conversation.settings?.onlyAdminsCanPost,
          maxMembers: maxMembersFor(conversation),
        },
        myRole: me.role,
      },
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * PATCH /api/chat/conversations/:id
 * Update group title / avatar. Owner or admin only.
 */
export const updateConversation = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;
    const { title, avatarUrl } = req.body;

    const me = await getMembership(conversationId, userId);
    if (!me) {
      return res.status(404).json({ success: false, message: 'Conversation not found or not a group' });
    }
    if (!isManagerRole(me.role)) {
      return res.status(403).json({ success: false, message: 'Only group owners and admins can edit the group' });
    }

    const conversation = await Conversation.findOneAndUpdate(
      { _id: conversationId, type: 'group' },
      { ...(title && { title }), ...(avatarUrl && { avatarUrl }) },
      { returnDocument: 'after' },
    ).lean();

    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversation not found or not a group' });
    }

    const populated = await populateMembers(conversation, { viewerId: userId });
    res.json({ success: true, conversation: populated });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * PATCH /api/chat/conversations/:id/settings
 * Body: { onlyAdminsCanPost?, maxMembers? } — owner or admin. `maxMembers`
 * cannot go below the current member count nor above CHAT_MAX_GROUP_MEMBERS.
 */
export const updateGroupSettings = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const conversationId = req.params.id as string;
    const body = parse(groupSettingsSchema, req.body ?? {});

    const me = await getMembership(conversationId, user._id);
    if (!me) return res.status(404).json({ success: false, message: 'Group not found' });
    if (!isManagerRole(me.role)) {
      return res.status(403).json({ success: false, message: 'Only group owners and admins can change settings' });
    }

    const set: Record<string, unknown> = {};
    if (body.onlyAdminsCanPost !== undefined) set['settings.onlyAdminsCanPost'] = body.onlyAdminsCanPost;
    if (body.maxMembers !== undefined) set['settings.maxMembers'] = body.maxMembers;

    const filter: Record<string, unknown> = { _id: conversationId, type: 'group' };
    if (body.maxMembers !== undefined) filter.participantCount = { $lte: body.maxMembers };
    const updated = await Conversation.findOneAndUpdate(filter, { $set: set }, { returnDocument: 'after' }).lean();
    if (!updated) {
      const exists = await Conversation.exists({ _id: conversationId, type: 'group' });
      if (!exists) return res.status(404).json({ success: false, message: 'Group not found' });
      return res.status(409).json({ success: false, message: 'maxMembers is below the current member count' });
    }

    res.json({
      success: true,
      settings: { onlyAdminsCanPost: !!updated.settings?.onlyAdminsCanPost, maxMembers: maxMembersFor(updated) },
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * POST /api/chat/conversations/:id/participants
 * Add members to a group. Owner or admin only. Body: { userIds: string[] }
 * Respects the group cap atomically (409 GROUP_FULL).
 */
export const addParticipants = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;
    const { userIds } = req.body;

    if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ success: false, message: 'userIds required' });
    }
    if (userIds.length > 500) {
      return res.status(400).json({ success: false, message: 'Add at most 500 members per request' });
    }

    const me = await getMembership(conversationId, userId);
    if (!me) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const conversation = await Conversation.findOne({ _id: conversationId, type: 'group' }, { _id: 1, createdBy: 1 }).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (!isManagerRole(me.role)) {
      return res.status(403).json({ success: false, message: 'Only group owners and admins can add members' });
    }

    const { added } = await syncParticipants(conversation._id as mongoose.Types.ObjectId, userIds, { addedBy: userId });

    const fresh = await Conversation.findById(conversation._id).lean();
    const populated = fresh ? await populateMembers(fresh, { viewerId: userId }) : null;

    // Only the newly added users get `new_conversation` (one batched emit).
    if (populated) emitNewConversationTo(added, populated);

    res.json({ success: true, conversation: populated, added });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * DELETE /api/chat/conversations/:id/participants/:userId
 * Leave (self) or remove a member. owner → anyone; admin → plain members.
 * When the owner leaves, ownership passes to the oldest admin / member.
 */
export const removeParticipant = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const currentUserId = user._id;
    const conversationId = req.params.id as string;
    const targetUserId = req.params.userId as string;

    if (!mongoose.isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'Invalid user id' });
    }

    const me = await getMembership(conversationId, currentUserId);
    if (!me) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const conversation = await Conversation.findOne({ _id: conversationId, type: 'group' }, { _id: 1 }).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const isSelf = String(currentUserId) === targetUserId;
    if (!isSelf) {
      const target = await getMembership(conversationId, targetUserId);
      if (!target) return res.status(404).json({ success: false, message: 'Member not found' });
      if (!canRemove(me.role, target.role)) {
        return res.status(403).json({ success: false, message: 'You do not have permission to remove this member' });
      }
    }

    const { remaining, newOwnerId } = await removeParticipantRow(conversation._id as mongoose.Types.ObjectId, targetUserId, {
      removedBy: currentUserId,
    });

    // Deactivate near-empty groups based on the transactional count.
    if (remaining < 2) {
      await Conversation.updateOne({ _id: conversation._id, isActive: true }, { $set: { isActive: false } });
    }

    const finalLean = await Conversation.findById(conversation._id).lean();
    const populated = finalLean ? await populateMembers(finalLean, { viewerId: currentUserId }) : null;

    res.json({ success: true, conversation: populated, newOwnerId });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * PATCH /api/chat/conversations/:id/members/:userId
 * Body: { role: 'admin' | 'member' | 'owner' } — 'owner' transfers ownership.
 */
export const updateMemberRole = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const conversationId = req.params.id as string;
    const targetUserId = req.params.userId as string;
    const { role } = parse(z.object({ role: z.enum(['owner', 'admin', 'member']) }), req.body ?? {});

    if (!mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    const conv = await Conversation.exists({ _id: conversationId, type: 'group' });
    if (!conv) return res.status(404).json({ success: false, message: 'Group not found' });

    await changeMemberRole({ conversationId, actorId: user._id, targetId: targetUserId, role });
    res.json({ success: true, userId: targetUserId, role });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * PUT /api/chat/conversations/:id/mute
 * Body: { mutedUntil: ISO-date | null } or { minutes: number } (0 = unmute).
 */
export const setConversationMute = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const conversationId = req.params.id as string;
    const body = parse(z.object({
      mutedUntil: z.iso.datetime().nullable().optional(),
      minutes: z.number().int().min(0).max(60 * 24 * 365 * 100).optional(),
    }), req.body ?? {});

    let until: Date | null = null;
    if (body.minutes !== undefined) until = body.minutes > 0 ? new Date(Date.now() + body.minutes * 60_000) : null;
    else if (body.mutedUntil) until = new Date(body.mutedUntil);

    const ok = await setMute(conversationId, user._id, until);
    if (!ok) return res.status(404).json({ success: false, message: 'Conversation not found' });
    res.json({ success: true, mutedUntil: until });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

// ── Messages ─────────────────────────────────────────────────────────────────

/**
 * GET /api/chat/conversations/:id/messages
 * Cursor-based paginated messages.
 *
 *   ?before=<cursor>   → older page (paginate up)
 *   ?after=<cursor>    → newer page (paginate down)
 *   ?around=<msgId>    → centered window (jump-to-message)
 *   ?anchor=<msgId>    → explicit "open at last-read" hint
 *   (none)             → **smart initial load** — server checks ChatReadCursor
 *                        for this user. If there are unread messages, loads
 *                        centered on the last-read message so the client lands
 *                        at the unread boundary. Otherwise loads the latest page.
 *
 * Response always includes `lastReadMessageId` (if available) so the client can
 * render the "unread messages" divider without a separate API call.
 */
export const getMessages = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;
    // Validate before casting: malformed and unknown/non-member ids are the
    // same 404 (no existence oracle, no CastError 500).
    if (!mongoose.isValidObjectId(conversationId) || !(await isParticipant(conversationId, userId))) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Conversation not found' });
    }
    const userObjId = new mongoose.Types.ObjectId(String(userId));
    const convObjId = new mongoose.Types.ObjectId(conversationId);

    const limit = Math.min(parseInt(req.query.limit as string) || 20, PAGINATION.MAX_LIMIT);
    const before = req.query.before as string | undefined;
    const after = req.query.after as string | undefined;
    const around = req.query.around as string | undefined;
    const anchor = req.query.anchor as string | undefined;
    const latest = req.query.latest === 'true';

    // Look up the user's read cursor for this conversation — needed for both
    // smart initial load and for returning lastReadMessageId in the response.
    const readCursor = await ChatReadCursor.findOne(
      { userId: userObjId, conversationId: convObjId },
      { lastReadMessageId: 1, lastReadAt: 1 },
    ).lean();

    const lastReadMsgId = readCursor?.lastReadMessageId?.toString() ?? null;

    let result;
    if (latest) result = await loadLatest(conversationId, limit);
    else if (before) result = await loadOlder(conversationId, before, limit);
    else if (after) result = await loadNewer(conversationId, after, limit);
    else if (around) result = await loadAround(conversationId, around, limit);
    else if (anchor) result = await loadWithAnchor(conversationId, anchor, limit);
    else {
      // ── Smart initial load ──────────────────────────────────────────────
      // Check if there are unread messages (foreign messages after the cursor).
      // If yes → load centered on the last-read message (anchor pattern).
      // If no  → load latest page (scroll-to-bottom).
      if (lastReadMsgId) {
        const unreadCount = await ChatMessage.countDocuments({
          conversationId: convObjId,
          senderId: { $ne: userObjId },
          createdAt: { $gt: readCursor!.lastReadAt },
        }, { limit: 1 }); // existence check only

        if (unreadCount > 0) {
          result = await loadWithAnchor(conversationId, lastReadMsgId, limit);
        } else {
          result = await loadLatest(conversationId, limit);
        }
      } else {
        result = await loadLatest(conversationId, limit);
      }
    }

    if (!result) {
      return res.status(404).json({ success: false, message: 'Target message not found' });
    }

    const decorated = await decorateMessages(result.messages, { userId: String(userId) });

    res.json({
      success: true,
      ...result,
      messages: decorated,
      // Always include the last-read message ID so the client can render
      // the "unread messages" divider without a separate API call.
      lastReadMessageId: lastReadMsgId,
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * POST /api/chat/conversations/:id/messages
 * Send a message. System conversations reject user replies; announcement
 * groups (`settings.onlyAdminsCanPost`) accept posts from owner/admins only.
 * Body: { text, replyTo?: { messageId, senderName, text }, contentType? }
 */
export const sendMessage = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;

    const membership = await getMembership(conversationId, userId);
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Conversation not found or inactive' });
    }

    const conversation = await Conversation.findOne({ _id: conversationId, isActive: true }, { type: 1, settings: 1 }).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversation not found or inactive' });
    }

    const refusal = ChatActionService.postingRefusal(conversation, membership.role);
    if (refusal) {
      return res.status(403).json({ success: false, message: refusal });
    }

    const validation = validateIncomingMessage(req.body ?? {});
    if (!validation.ok) {
      return res.status(400).json({ success: false, reason: validation.reason });
    }
    const normalized = validation.message;
    const meterInput = normalized.text || normalized.emoji || '';
    const previewText = buildPreviewText(normalized);

    const outcome = await ChatActionService.saveAndEmitMessage(
      conversationId,
      userId,
      user.name,
      normalized,
      previewText,
      meterInput,
      res
    );

    if (!outcome.ok) {
      if (outcome.status === 402) return;
      return res.status(outcome.status).json({ success: false, ...outcome.body });
    }

    const { message, tokens, outboxEventId } = outcome;

    const decorated = {
      ...message.toObject(),
      isYou: true,
      deliveryStatus: 'sent',
      forwarded: false,
      readCount: 0,
      readByAll: false,
    };

    await ChatActionService.broadcastAndPostProcessMessage(
      message,
      conversationId,
      user.name,
      previewText,
      userId,
      { outboxEventId },
    );

    res.status(201).json({
      success: true,
      message: decorated,
      billing: { cost: tokens.cost, units: tokens.units, balance: tokens.balance },
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * DELETE /api/chat/conversations/:id/messages/:messageId
 * Soft delete (text replaced with "This message was deleted"). Caller must be
 * a member; may delete own messages, or any message as group owner/admin.
 * System messages cannot be deleted.
 */
export const deleteMessage = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const conversationId = req.params.id as string;
    const messageId = req.params.messageId as string;

    // Membership required; own messages, or any message for group owners/admins;
    // system messages are never deletable (see performDeleteMessage).
    const outcome = await ChatActionService.performDeleteMessage({
      messageId,
      conversationId,
      actor: { kind: 'user', userId: String(userId) },
    });
    if (!outcome.ok) {
      return res.status(outcome.status).json({ success: false, code: outcome.code, message: outcome.message });
    }

    res.json({ success: true, message: outcome.message });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

// ── Read Receipts ────────────────────────────────────────────────────────────

/**
 * POST /api/chat/conversations/:id/messages/read
 * Body: { messageIds: string[] }
 *
 * Advances the caller's read cursor to the newest of the supplied messages
 * (one read + one write, no per-message documents). Response / socket
 * contract is unchanged: `markedIds` and `receipts_update.messageIds` list
 * the supplied ids that became newly read; `receipts_update` additionally
 * carries `lastReadAt` / `lastReadMessageId` (additive).
 */
export const markMessagesRead = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = String(user._id);
    const conversationId = req.params.id as string;

    const rawIds = Array.isArray(req.body?.messageIds) ? (req.body.messageIds as unknown[]) : [];
    const messageIds = rawIds
      .filter((x): x is string => typeof x === 'string' && mongoose.isValidObjectId(x))
      .slice(0, 200);

    if (messageIds.length === 0) return res.json({ success: true, markedIds: [] });

    if (!(await isParticipant(conversationId, user._id))) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const { markedIds, lastReadAt, lastReadMessageId } = await markReadUpTo({
      conversationId,
      messageIds,
      identity: { userId },
    });

    if (markedIds.length === 0) return res.json({ success: true, markedIds: [] });

    try {
      emitChatReceipts(getChatMessagesNamespace(), conversationId, {
        userId,
        messageIds: markedIds,
        readAt: new Date().toISOString(),
        lastReadAt: lastReadAt ? lastReadAt.toISOString() : null,
        lastReadMessageId,
      });
      // The actor's other devices refresh their badge.
      emitChatUnreadChanged(getChatListNamespace(), userId, { conversationId, count: -1 });
    } catch { /* socket layer absent (tests / worker) */ }

    res.json({ success: true, markedIds });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * GET /api/chat/conversations/:id/messages/:messageId/seen?names=N
 *
 * "Seen by" computed from read cursors (never per-message docs):
 *   direct → { seen: boolean, count }
 *   group  → { count, readers: first N (≤50) most recent readers } when
 *            `names` is given, else just the count.
 */
export const getMessageSeenBy = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const conversationId = req.params.id as string;
    const messageId = req.params.messageId as string;
    if (!mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    if (!(await isParticipant(conversationId, user._id))) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }
    const [conversation, message] = await Promise.all([
      Conversation.findById(conversationId, { type: 1 }).lean(),
      ChatMessage.findOne({ _id: messageId, conversationId }, { createdAt: 1, senderId: 1, senderName: 1 }).lean(),
    ]);
    if (!conversation || !message) return res.status(404).json({ success: false, message: 'Message not found' });

    const names = conversation.type === 'direct' ? 0 : Math.min(parseInt(String(req.query.names ?? '0'), 10) || 0, 50);
    const { count, readers } = await seenBy({
      conversationId,
      message: { _id: message._id, createdAt: message.createdAt as Date, senderId: message.senderId, senderName: message.senderName },
      names,
    });

    res.json({
      success: true,
      messageId,
      count,
      ...(conversation.type === 'direct' ? { seen: count > 0 } : {}),
      ...(names > 0 ? { readers } : {}),
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

// ── Unread Counts ────────────────────────────────────────────────────────────

/** Badge ceiling: the UI renders "99+" past this. */
const UNREAD_COUNT_CEILING = 100;
/** Max conversations evaluated per call (most recently active first). */
const UNREAD_CONV_CAP = 200;
/** Parallel count queries in flight. */
const UNREAD_CONCURRENCY = 16;

/**
 * GET /api/chat/unread-counts
 *
 * Per-conversation unread count = foreign messages after my cursor, each a
 * `countDocuments(..., { limit: 100 })` on the
 * { conversationId, createdAt, _id } index — the scan stops at the ceiling,
 * so a 50 000-message backlog costs the same as a 100-message one.
 *
 * Response: { counts, lastReadMap, mutedMap }
 *   counts      conversationId → 1..100 (missing = 0; 100 means "99+")
 *   lastReadMap conversationId → lastReadMessageId (only when unread)
 *   mutedMap    conversationId → mutedUntil ISO (only when currently muted; additive)
 */
export const getUnreadCounts = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userObjId = new mongoose.Types.ObjectId(String(user._id));

    const memberships = await ConversationParticipant.find(
      { userId: userObjId },
      { conversationId: 1, mutedUntil: 1, _id: 0 },
    ).lean();
    if (memberships.length === 0) {
      return res.json({ success: true, counts: {}, lastReadMap: {}, mutedMap: {} });
    }

    const now = new Date();
    const mutedMap: Record<string, string> = {};
    for (const m of memberships) {
      if (m.mutedUntil && m.mutedUntil > now) mutedMap[String(m.conversationId)] = m.mutedUntil.toISOString();
    }

    const activeConvs = await Conversation.find(
      { _id: { $in: memberships.map((m) => m.conversationId) }, isActive: true },
      { _id: 1 },
    )
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .limit(UNREAD_CONV_CAP)
      .lean();
    if (activeConvs.length === 0) {
      return res.json({ success: true, counts: {}, lastReadMap: {}, mutedMap });
    }
    const convIds = activeConvs.map((c) => c._id as mongoose.Types.ObjectId);

    const cursors = await ChatReadCursor.find(
      { userId: userObjId, conversationId: { $in: convIds } },
      { conversationId: 1, lastReadAt: 1, lastReadMessageId: 1, _id: 0 },
    ).lean();
    const cursorByConv = new Map(cursors.map((c) => [String(c.conversationId), c]));

    const counts: Record<string, number> = {};
    for (let i = 0; i < convIds.length; i += UNREAD_CONCURRENCY) {
      const slice = convIds.slice(i, i + UNREAD_CONCURRENCY);
      const results = await Promise.all(slice.map((cid) => {
        const cur = cursorByConv.get(String(cid));
        const filter: Record<string, unknown> = { conversationId: cid, senderId: { $ne: userObjId } };
        if (cur) filter.createdAt = { $gt: cur.lastReadAt };
        return ChatMessage.countDocuments(filter, { limit: UNREAD_COUNT_CEILING });
      }));
      slice.forEach((cid, j) => { if (results[j]! > 0) counts[String(cid)] = results[j]!; });
    }

    const lastReadMap: Record<string, string | null> = {};
    for (const [convIdStr, cur] of cursorByConv) {
      if (counts[convIdStr] !== undefined && cur.lastReadMessageId) {
        lastReadMap[convIdStr] = String(cur.lastReadMessageId);
      }
    }

    res.json({ success: true, counts, lastReadMap, mutedMap });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

// ── User Search (for starting new conversations) ────────────────────────────

/**
 * GET /api/chat/users/search?q=<query>
 * Search users by name or username. Returns paginated results excluding self.
 */
/** Longest accepted user-search query (longer input is truncated). */
export const USER_SEARCH_MAX_LEN = 64;

export const searchUsers =async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    // Escaped literal match, length-capped: user input never becomes a regex.
    const q = (typeof req.query.q === 'string' ? req.query.q : '').trim().slice(0, USER_SEARCH_MAX_LEN);
    const { page, limit, skip } = parsePage(req, 15);

    if (!q) {
      return res.json({ success: true, users: [], pagination: buildPageEnvelope(0, { page, limit, skip }) });
    }

    const regex = new RegExp(escapeRegex(q), 'i');
    const filter = {
      _id: { $ne: userId },
      $or: [{ name: regex }, { username: regex }],
    };

    const [users, total] = await Promise.all([
      User.find(filter)
        .select('name username avatar bio')
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    res.json({
      success: true,
      users,
      pagination: buildPageEnvelope(total, { page, limit, skip }),
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * GET /api/chat/conversations/:id/messages/:messageId/info
 *   ?limit=20&readersAfter=<token>&notReadAfter=<token>
 *
 * Message info for the caller's OWN message (403 otherwise). Eligible
 * recipients = members who joined at/before the message, minus the sender.
 * Response:
 *   { success, messageId, totalRecipients, readCount, deliveredSupported: false,
 *     readers: [{ userId, name, username, avatar, readAt }],   // newest read first
 *     readersNextCursor: string | null,
 *     notRead: [{ userId, name, username, avatar }],           // join order
 *     notReadNextCursor: string | null }
 */
export const getMessageInfo = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const conversationId = req.params.id as string;
    const messageId = req.params.messageId as string;
    if (!mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    if (!(await isParticipant(conversationId, user._id))) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }
    const message = await ChatMessage.findOne({ _id: messageId, conversationId }, { createdAt: 1, senderId: 1, conversationId: 1 }).lean();
    if (!message) return res.status(404).json({ success: false, message: 'Message not found' });
    if (String(message.senderId ?? '') !== String(user._id)) {
      return res.status(403).json({ success: false, message: 'Message info is only available for your own messages' });
    }

    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '20'), 10) || 20, 1), 100);
    const ref = { _id: message._id, createdAt: message.createdAt as Date, senderId: message.senderId, conversationId: message.conversationId };
    const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    const [counts, readers, notRead] = await Promise.all([
      exactCounts(ref),
      readersPage(ref, limit, str(req.query.readersAfter)),
      notReadPage(ref, limit, str(req.query.notReadAfter)),
    ]);

    res.json({
      success: true,
      messageId,
      totalRecipients: counts.totalRecipients,
      readCount: counts.readCount,
      deliveredSupported: false,
      readers: readers.items,
      readersNextCursor: readers.nextCursor,
      notRead: notRead.items,
      notReadNextCursor: notRead.nextCursor,
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * POST /api/chat/conversations/:id/revoke-guest-link
 *
 * Revoke every signed guest link to this conversation by bumping its
 * `linkVersion` (part of the link signature — see utils/signature.util).
 * Owner/admin of the conversation only. Connected guest sockets are
 * disconnected; new links (POST /api/public/chat/conversation/signed-url)
 * are signed with the new version.
 */
export const revokeGuestLink = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const conversationId = req.params.id as string;
    const me = mongoose.isValidObjectId(conversationId) ? await getMembership(conversationId, user._id) : null;
    if (!me) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Conversation not found' });
    if (!isManagerRole(me.role)) {
      return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Only the conversation owner or an admin can revoke guest links' });
    }

    const updated = await Conversation.findOneAndUpdate(
      { _id: conversationId },
      { $inc: { linkVersion: 1 } },
      { returnDocument: 'after', projection: { linkVersion: 1 } },
    ).lean();
    if (!updated) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Conversation not found' });

    // Drop live guest sockets that were admitted with an old link.
    try {
      for (const s of getChatMessagesNamespace().sockets.values()) {
        if (s.data?.isGuest !== false && s.data?.allowedConversationId === conversationId && !s.data?.userId) s.disconnect(true);
      }
    } catch { /* socket layer absent */ }

    res.json({ success: true, linkVersion: updated.linkVersion ?? 0 });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};
