import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Issue, IssueMessage, IssueReadCursor, type IssueMessageDoc } from './support.model.js';
import { publishWebhookEvent } from '../webhooks/webhook.publisher.js';
import { canAccessIssue, isSupportStaff, issueGuestToken, verifiedGuestIssueIds } from './issueAccess.js';
import {
  getSupportMessagesNamespace,
  getSupportListNamespace,
} from '../../socket/index.js';
import {
  emitNewReply,
  emitStatusChange,
  emitReceipts,
} from './socket/supportMessages.channel.js';
import {
  emitUnreadChanged,
  emitIssueListUpdated,
  emitSupportActivity,
} from './socket/supportList.channel.js';
import { markIssueMessagesRead, markSentReplyRead } from './services/readCursor.service.js';
import {
  loadLatest,
  loadOlder,
  loadNewer,
  loadAround,
  loadWithAnchor,
  type FetchPageResult,
} from './services/messageFetch.service.js';
import { parsePage, buildPageEnvelope, PAGINATION } from '../../utils/pagination.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';

/**
 * Decorate raw messages with `isYou` and `deliveryStatus` for the wire.
 *
 * Read state is derived entirely from IssueReadCursor rows: a message is
 * "read" iff there exists a non-sender cursor for this issue whose
 * lastReadAt has advanced past the message's createdAt. One indexed query
 * per page covers any number of messages — no per-message receipts table.
 *
 * Self-cursors are intentionally ignored: the sender having "read" their
 * own message says nothing about whether the recipient saw it.
 */
const decorateMessages = async (
  rawMessages: any[],
  currentUserId?: string,
  guest: { viewer: boolean; lastReadAt?: Date | null } = { viewer: false },
) => {
  if (rawMessages.length === 0) return [];

  const issueId = rawMessages[0].issueId;
  const cursors = await IssueReadCursor.find(
    { issueId },
    { userId: 1, lastReadAt: 1 },
  ).lean();

  return rawMessages.map((m) => {
    const senderId = m.senderId?.toString();
    const isRead = cursors.some(
      (c: any) =>
        c.userId.toString() !== senderId &&
        c.lastReadAt >= m.createdAt,
    ) || (m.senderRole !== 'Guest' && !!guest.lastReadAt && guest.lastReadAt >= m.createdAt);
    return {
      ...m,
      isYou: currentUserId ? senderId === currentUserId : guest.viewer && m.senderRole === 'Guest',
      deliveryStatus: isRead ? 'read' : 'sent',
    };
  });
};

export const createIssue = async (req: Request, res: Response) => {
  try {
    const { category, title, description, priority, metadata, guestInfo } = req.body;
    const user = (req as any).user;
    
    const issueData: any = {
      category,
      title,
      description,
      priority,
      metadata,
    };

    if (user) {
      issueData.userId = user.id;
      issueData.role = 'User';
      issueData.isGuest = false;
    } else if (guestInfo && guestInfo.name && guestInfo.email) {
      issueData.guestInfo = guestInfo;
      issueData.role = 'Guest';
      issueData.isGuest = true;
    } else {
      return res.status(400).json({ success: false, message: 'User or Guest info required' });
    }

    const issue = await Issue.create(issueData);
    publishWebhookEvent('ticket.created', { kind: 'ticket', ticketId: String(issue._id) }, {
      ticketId: String(issue._id), title: issue.title, category: issue.category, priority: issue.priority,
      status: issue.status, isGuest: issue.isGuest, userId: issue.userId ? String(issue.userId) : null,
    });
    // Guests get a ticket token once; it is their only proof of ownership.
    emitSupportActivity(issue); // new ticket appears in agents' queues live
    res.status(201).json({ success: true, issue,...(issue.isGuest ? { guestToken: issueGuestToken(String(issue._id)) } : {}) });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

/** Comma-separated enum list from the query string; unknown values are dropped. */
const enumList = <T extends string>(raw: unknown, allowed: readonly T[]): T[] =>
  typeof raw === 'string' ? raw.split(',').map((s) => s.trim().toUpperCase()).filter((s): s is T => (allowed as readonly string[]).includes(s)) : [];

/**
 * List filters shared by /my and /all:
 *   ?status=OPEN,IN_PROGRESS  ?priority=HIGH,CRITICAL  ?category=billing
 *   ?q=<text>  (title contains, or a full ticket id)
 */
const listFilter = (req: Request): Record<string, unknown> => {
  const f: Record<string, unknown> = {};
  const status = enumList(req.query.status, STATUSES);
  const priority = enumList(req.query.priority, PRIORITIES);
  if (status.length) f.status = { $in: status };
  if (priority.length) f.priority = { $in: priority };
  if (typeof req.query.category === 'string' && req.query.category.trim()) f.category = req.query.category.trim().slice(0, 60);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().replace(/^#/, '').slice(0, 80) : '';
  if (q) {
    f.$or = mongoose.isValidObjectId(q) && q.length === 24
      ? [{ _id: new mongoose.Types.ObjectId(q) }]
      : [{ title: { $regex: escapeRegex(q), $options: 'i' } }];
  }
  return f;
};

export const getMyIssues = async (req: Request, res: Response) => {
  try {
    const pageParams = parsePage(req);
    const { limit, skip } = pageParams;

    const user = (req as any).user;
    // Guests list only tickets whose tokens they hold ("id:token,...").
    const guestIssueIds = verifiedGuestIssueIds(req.query.guestTickets);

    let query: any = {};
    if (user) {
      query.$or = [
        { userId: user.id },
        { _id: { $in: guestIssueIds } }
      ];
    } else if (guestIssueIds.length > 0) {
      query._id = { $in: guestIssueIds };
    } else {
      // Same envelope as the normal path (anonymous with no tickets = empty page).
      return res.status(200).json({ success: true, issues: [], pagination: buildPageEnvelope(0, pageParams) });
    }

    // Ownership ($or) and the user's filters must both hold.
    const extra = listFilter(req);
    if (Object.keys(extra).length) query = { $and: [query, extra] };

    const totalCount = await Issue.countDocuments(query);
    const issues = await Issue.find(query)
      .populate('metadata.linkedTheatreId', 'name city')
      .populate('metadata.linkedMovieId', 'title posterUrl')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      issues,
      pagination: buildPageEnvelope(totalCount, pageParams),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const getAllIssues = async (req: Request, res: Response) => {
  try {
    const pageParams = parsePage(req);
    const { limit, skip } = pageParams;

    const filter = listFilter(req);
    const totalCount = await Issue.countDocuments(filter);
    const issues = await Issue.find(filter)
      .populate('userId', 'name email role')
      .populate('metadata.linkedTheatreId', 'name city')
      .populate('metadata.linkedMovieId', 'title posterUrl')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      issues,
      pagination: buildPageEnvelope(totalCount, pageParams),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

/**
 * GET /issues/:id/messages
 *
 * Thin mode-dispatcher around `messageFetch.service`. Exactly one of these
 * query params should be set; if none are, we fetch the latest page.
 *
 *   ?before=<cursor>   → older page (paginate up)
 *   ?after=<cursor>    → newer page (paginate down, window refill)
 *   ?around=<msgId>    → centered window (jump-to-message)
 *   ?anchor=<msgId>    → "open with last-read hint" — server picks latest or
 *                        falls through to around() so the unread boundary is
 *                        always in the response
 *   (none)             → latest page
 *
 * All paths return the same response shape:
 *   { success, messages, hasBefore, hasAfter, beforeCursor, afterCursor, targetIndex? }
 *
 * Decoration (isYou + deliveryStatus) and the unread-cursor join are the
 * only pieces that touch the request user, so they live here in the controller.
 */
export const getIssueMessages = async (req: Request, res: Response) => {
  try {
    const issueId = req.params.id as string;
    if (!mongoose.isValidObjectId(issueId)) return res.status(404).json({ success: false, message: 'Ticket not found' });
    const ticket = await Issue.findById(issueId, { userId: 1, isGuest: 1, guestLastReadAt: 1 }).lean();
    if (!ticket || !canAccessIssue(req, ticket)) return res.status(404).json({ success: false, message: 'Ticket not found' });
    const limit = Math.min(parseInt(req.query.limit as string) || 20, PAGINATION.MAX_LIMIT);

    const before = req.query.before as string | undefined;
    const after  = req.query.after  as string | undefined;
    const around = req.query.around as string | undefined;
    const anchor = req.query.anchor as string | undefined;

    let result: FetchPageResult | null;
    if (before)      result = await loadOlder(issueId, before, limit);
    else if (after)  result = await loadNewer(issueId, after, limit);
    else if (around) result = await loadAround(issueId, around, limit);
    else if (anchor) result = await loadWithAnchor(issueId, anchor, limit);
    else             result = await loadLatest(issueId, limit);

    if (!result) {
      return res.status(404).json({ success: false, message: 'Target message not found' });
    }

    const currentUserId = (req as any).user?.id;
    const messages = await decorateMessages(result.messages, currentUserId, {
      viewer: !currentUserId && !!ticket.isGuest,
      lastReadAt: ticket.guestLastReadAt ?? null,
    });

    return res.status(200).json({
      success:     true,
      messages,
      hasBefore:    result.hasBefore,
      hasAfter:    result.hasAfter,
      beforeCursor: result.beforeCursor,
      afterCursor: result.afterCursor,
      ...(result.targetIndex !== undefined && { targetIndex: result.targetIndex }),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export type IssueStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

/**
 * Status transition caused by a reply (pure; unit-tested).
 *   staff:    OPEN → IN_PROGRESS; any other status is left alone (a staff
 *             note on a RESOLVED / CLOSED ticket does not reopen it).
 *   customer: RESOLVED → OPEN (reopened, a system note is added);
 *             CLOSED → refused (open a new ticket); otherwise unchanged.
 */
export const statusAfterReply = (
  current: IssueStatus,
  byStaff: boolean,
): { status: IssueStatus; reopened?: true } | { refused: string } => {
  if (byStaff) return { status: current === 'OPEN' ? 'IN_PROGRESS' : current };
  if (current === 'CLOSED') return { refused: 'This ticket is closed. Please open a new ticket.' };
  if (current === 'RESOLVED') return { status: 'OPEN', reopened: true };
  return { status: current };
};

export const addReply = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { text, replyTo } = req.body ?? {};

    const issue = mongoose.isValidObjectId(id) ? await Issue.findById(id) : null;
    if (!issue) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Ticket not found' });

    // Validate access:
    const user = (req as any).user;

    const isOwner = user && issue.userId?.toString() === user.id;
    const isAdmin = isSupportStaff(req);
    const isGuestOwner = !user && canAccessIssue(req, issue);

    if (!isOwner && !isAdmin && !isGuestOwner) {
      return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Unauthorized' });
    }

    const transition = statusAfterReply(issue.status, isAdmin);
    if ('refused' in transition) {
      return res.status(409).json({ success: false, code: 'TICKET_CLOSED', message: transition.refused });
    }

    const msgData: any = {
      issueId: id as string,
      senderId: user?.id,
      senderName: user ? user.name : issue.guestInfo?.name || 'Guest',
      senderRole: isAdmin ? 'Admin' : (user ? 'User' : 'Guest'),
      text,
    };
    if (replyTo?.messageId) {
      msgData.replyTo = {
        messageId: replyTo.messageId,
        senderName: replyTo.senderName,
        text: replyTo.text?.slice(0, 200),
      };
    }
    const newMessage = await IssueMessage.create(msgData);

    const previousStatus = issue.status;
    issue.status = transition.status;
    if (previousStatus !== issue.status) await issue.save();
    else await Issue.updateOne({ _id: issue._id }, { $currentDate: { updatedAt: true } }); // activity sort

    // Customer reply reopened a resolved ticket: leave a visible system note.
    let reopenNote: IssueMessageDoc | null = null;
    if ('reopened' in transition && transition.reopened) {
      const notes = await IssueMessage.create([{
        issueId: issue._id,
        senderName: 'System',
        senderRole: 'System',
        text: 'Ticket reopened by customer reply.',
      }]);
      reopenNote = notes[0] ?? null;
    }

    publishWebhookEvent('ticket.replied', { kind: 'ticket', ticketId: String(issue._id) }, {
      ticketId: String(issue._id),
      message: { _id: String(newMessage._id), senderId: newMessage.senderId ? String(newMessage.senderId) : null, senderName: newMessage.senderName, senderRole: newMessage.senderRole, text: newMessage.text, createdAt: newMessage.createdAt },
    });
    if (previousStatus !== issue.status) {
      publishWebhookEvent('ticket.status_changed', { kind: 'ticket', ticketId: String(issue._id) }, { ticketId: String(issue._id), from: previousStatus, to: issue.status });
    }

    const wirePayload = {
      ...newMessage.toObject(),
      deliveryStatus: 'sent' as const,
    };

    // Broadcast to all clients watching this issue (each client decides isYou locally)
    try {
      emitNewReply(getSupportMessagesNamespace(), id as string, wirePayload);
      if (reopenNote) emitNewReply(getSupportMessagesNamespace(), id as string, { ...reopenNote.toObject(), deliveryStatus: 'sent' as const });
    } catch { /* socket not initialized in tests */ }

    // Tell the *other* party (issue owner) their list-side badge should bump.
    // Sender's own list view ignores this because the client filters by senderId.
    try {
      const recipientId = issue.userId?.toString();
      // Notify the issue owner
      if (recipientId) {
        emitUnreadChanged(getSupportListNamespace(), recipientId, {
          issueId: id as string,
          count: -1,
        });
        emitIssueListUpdated(getSupportListNamespace(), recipientId, {
          issueId: id as string,
          status: issue.status,
          lastActivityAt: new Date().toISOString(),
        });
      }

      // If an admin is replying, also notify all admins (including self for multi-session sync)
      // Actually, we can just broadcast to the admin room or specific admins.
      // But for simplicity, if current user is admin, we already notified them if they are the owner.
      // If we want ALL admins to stay in sync, we'd need an admin room.
      // For now, let's just make sure the sender (if user) gets the update too.
      // A reply can move the status (e.g. RESOLVED → OPEN): tell open threads.
      if (previousStatus !== issue.status) emitStatusChange(getSupportMessagesNamespace(), id as string, issue.status);
      // Agents' queues (all agents, every tab) refresh on any ticket activity.
      emitSupportActivity(issue);

      if (user?.id && user.id !== recipientId) {
        emitUnreadChanged(getSupportListNamespace(), user.id, {
          issueId: id as string,
          count: -1,
        });
        emitIssueListUpdated(getSupportListNamespace(), user.id, {
          issueId: id as string,
          status: issue.status,
          lastActivityAt: new Date().toISOString(),
        });
      }
    } catch { /* socket optional */ }

    // Advance the sender's read cursor to their own message.
    // When a user sends a message they've obviously read everything up to it.
    if (user?.id) {
      markSentReplyRead({
        userId:           user.id,
        issueId:          id as string,
        messageId:        String(newMessage._id),
        messageCreatedAt: newMessage.createdAt,
      }).catch(() => {/* fire-and-forget */});
    }

    res.status(200).json({ success: true, message: { ...wirePayload, isYou: true }, status: issue.status });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

/**
 * POST /issues/:id/messages/read
 * Body: { messageIds: string[] }
 *
 * Marks the given messages as read by the current user — purely by
 * advancing the IssueReadCursor to the latest non-self message in the
 * batch. No per-message receipts table; the cursor alone is enough
 * because reads are monotonic.
 *
 * Emits a 'receipts_update' socket event so the sender's UI can update the
 * tick indicator without polling.
 */
export const markMessagesRead = async (req: Request, res: Response) => {
  try {
    const id = req.params.id!;
    const { messageIds } = (req.body ?? {}) as { messageIds: string[] };
    const userId = req.user?.id;

    const ticket = mongoose.isValidObjectId(id) ? await Issue.findById(id, { userId: 1, isGuest: 1, guestLastReadAt: 1 }).lean() : null;
    if (!ticket || !canAccessIssue(req, ticket)) {
      if (!userId && !req.headers['x-guest-token']) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Auth required' });
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Ticket not found' });
    }
    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      return res.status(200).json({ success: true, updated: 0 });
    }

    // Guest holding the ticket token: the read position lives on the ticket.
    if (!userId) {
      const msgs = await IssueMessage.find(
        { _id: { $in: messageIds.filter((m) => mongoose.isValidObjectId(m)).slice(0, 200) }, issueId: id, senderRole: { $ne: 'Guest' } },
        { createdAt: 1 },
      ).lean();
      if (msgs.length === 0) return res.status(200).json({ success: true, updated: 0 });
      const newest = msgs.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      await Issue.updateOne(
        { _id: id, $or: [{ guestLastReadAt: null }, { guestLastReadAt: { $lt: newest.createdAt } }] },
        { $set: { guestLastReadAt: newest.createdAt, guestLastReadMessageId: newest._id } },
        { timestamps: false },
      );
      const ids = msgs.map((m) => String(m._id));
      try {
        emitReceipts(getSupportMessagesNamespace(), String(id), { guest: true, messageIds: ids });
      } catch { /* socket optional */ }
      return res.status(200).json({ success: true, updated: ids.length });
    }

    // Fetch the messages so we can echo non-self ids back to senders for
    // the tick UI and feed them to the pointer-advance service.
    const messages = await IssueMessage.find(
      { _id: { $in: messageIds }, issueId: id },
      { senderId: 1 },
    ).lean();

    const nonSelfIds = messages
      .filter((m: any) => m.senderId?.toString() !== userId)
      .map((m: any) => m._id.toString());

    // Advance the per-user read cursor. Monotonic — never moves backward.
    const cursor = await markIssueMessagesRead({
      userId,
      issueId: id as string,
      messageIds: nonSelfIds,
    });

    // Notify other clients in the issue room so their tick UI updates.
    // Always emit when there are non-self messages — even if the cursor didn't
    // advance, the sender still needs per-message read status.
    if (nonSelfIds.length > 0) {
      try {
        emitReceipts(getSupportMessagesNamespace(), id as string, {
          userId,
          messageIds: nonSelfIds,
        });
      } catch { /* socket optional */ }
    }

    // Tell the actor's *own* other devices to clear/update the badge.
    if (cursor) {
      try {
        emitUnreadChanged(getSupportListNamespace(), userId, {
          issueId: id as string,
          count: 0,
          lastReadMessageId: (cursor as any).lastReadMessageId?.toString() ?? null,
        });
      } catch { /* socket optional */ }
    }

    res.status(200).json({ success: true, updated: nonSelfIds.length });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

/**
 * GET /issues/unread-counts
 * Returns a map of issueId → unread message count for the current user,
 * plus a parallel lastReadMap of issueId → last-read messageId for the
 * jump-to-backlog anchor.
 *
 * Derivation: for each accessible issue, the user's IssueReadCursor gives
 * us a per-issue cutoff timestamp; the unread count is the number of
 * messages from other senders with createdAt strictly after that cutoff
 * (or all foreign messages if no cursor exists yet).
 */
export const getUnreadCounts = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(200).json({ success: true, counts: {}, lastReadMap: {} });

    const userObjId = new mongoose.Types.ObjectId(userId);
    const isAdmin = isSupportStaff(req);
    const issueFilter = isAdmin ? {} : { userId: userObjId };
    const issues = await Issue.find(issueFilter, { _id: 1 }).lean();
    const issueIds = issues.map((i: any) => i._id);
    if (issueIds.length === 0) {
      return res.status(200).json({ success: true, counts: {}, lastReadMap: {} });
    }

    // One indexed query: this user's cursor for every accessible issue.
    const cursors = await IssueReadCursor.find(
      { userId: userObjId, issueId: { $in: issueIds } },
      { issueId: 1, lastReadAt: 1, lastReadMessageId: 1 },
    ).lean();

    // Single aggregation that joins each foreign message against my cursor
    // for that issue and counts only the ones past my cutoff. Cursor-less
    // issues fall through the $or as "everything is unread".
    const result = await IssueMessage.aggregate([
      { $match: { issueId: { $in: issueIds }, senderId: { $ne: userObjId } } },
      {
        $lookup: {
          from: 'issuereadcursors',
          let: { iid: '$issueId' },
          pipeline: [
            { $match: { $expr: { $and: [
              { $eq: ['$issueId', '$$iid'] },
              { $eq: ['$userId', userObjId] },
            ] } } },
            { $project: { lastReadAt: 1 } },
          ],
          as: 'cur',
        },
      },
      { $match: {
          $expr: {
            $or: [
              { $eq: [{ $size: '$cur' }, 0] },
              { $gt: ['$createdAt', { $arrayElemAt: ['$cur.lastReadAt', 0] }] },
            ],
          },
      } },
      { $group: { _id: '$issueId', count: { $sum: 1 } } },
    ]);

    const counts: Record<string, number> = {};
    for (const row of result) counts[row._id.toString()] = row.count;

    // Surface the last-read anchor for issues with unread messages so the
    // client can jump-to-backlog on open. Already-current threads don't
    // need an anchor.
    const lastReadMap: Record<string, string> = {};
    for (const c of cursors as any[]) {
      const idStr = c.issueId.toString();
      if (counts[idStr] && c.lastReadMessageId) {
        lastReadMap[idStr] = c.lastReadMessageId.toString();
      }
    }

    res.status(200).json({ success: true, counts, lastReadMap });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const updateIssueStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    // Validate status
    const validStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const issue = mongoose.isValidObjectId(id) ? await Issue.findById(id) : null;
    if (!issue) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Ticket not found' });

    // Staff (support.manage) may set any status. Owners — signed-in, or a
    // guest holding the ticket token (x-guest-token) — may only close.
    const isAdmin = isSupportStaff(req);
    const isOwner = !!req.user && issue.userId?.toString() === req.user.id;
    const isGuestOwner = !req.user && canAccessIssue(req, issue);
    if (!req.user && !isGuestOwner) {
      return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Authentication required' });
    }

    if (!isAdmin && (!(isOwner || isGuestOwner) || status !== 'CLOSED')) {
      return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Unauthorized status transition' });
    }

    const fromStatus = issue.status;
    issue.status = status;
    await issue.save();

    if (fromStatus !== status) {
      publishWebhookEvent('ticket.status_changed', { kind: 'ticket', ticketId: String(issue._id) }, { ticketId: String(issue._id), from: fromStatus, to: status });
    }
    // Broadcast status change to all clients watching this issue
    emitStatusChange(getSupportMessagesNamespace(), id as string, status);
    emitSupportActivity(issue); // list rows (owner + agents) reflect the new status live

    res.status(200).json({ success: true, message: `Ticket status updated to ${status}` });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
