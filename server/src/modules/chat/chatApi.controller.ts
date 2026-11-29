import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { createApiConversation } from './services/conversationCreator.service.js';
import { signConversation, clampTtlMinutes } from '../../utils/signature.util.js';
import { env } from '../../env.js';
import {
  Conversation,
  ChatMessage,
  ChatReadCursor,
  ConversationParticipant,
} from './models/chat.model.js';
import { User } from '../../models/user.model.js';
import { PAGINATION } from '../../utils/pagination.js';
import {
  loadLatest,
  loadOlder,
  loadNewer,
  loadAround,
  loadWithAnchor,
} from './services/chatMessageFetch.service.js';
import { markReadUpTo } from './services/chatReadCursor.service.js';
import { decorateMessages } from './chat.helpers.js';
import {
  getChatMessagesNamespace,
} from '../../socket/index.js';
import { emitChatReceipts } from './socket/chatMessages.channel.js';
import { validateIncomingMessage, buildPreviewText } from './services/contentTypeValidator.js';
import { resolveAccess } from '../catalog/entitlement.service.js';
import { canAfford } from '../billing/charge.service.js';
import { SERVICE_KEYS } from '../catalog/catalog.registry.js';
import * as ChatActionService from './services/chatAction.service.js';
import { attachDirectPeer, populateMembers } from './services/conversationParticipants.service.js';
import { emitNewConversationTo } from './services/chatFanout.service.js';
import { publishWebhookEvent } from '../webhooks/webhook.publisher.js';
import { guestAllowanceRefusal } from './services/guestAllowance.js';

// ── Conversations ────────────────────────────────────────────────────────────

export const createChatConversation = async (req: Request, res: Response) => {
  try {
    const { name, email, externalId } = req.body ?? {};

    if (!name || !email || typeof name !== 'string' || typeof email !== 'string') {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', message: 'Name and email are required' });
    }
    // Optional opaque id from the caller (e.g. a random id per website chat).
    if (externalId !== undefined && (typeof externalId !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(externalId))) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', message: 'externalId must be 16-64 letters, digits, "-" or "_"' });
    }

    const apiKeyUser = req.user;
    if (!apiKeyUser) {
      return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Unauthorized' });
    }

    const { conversation, existing } = await createApiConversation({
      createdBy: apiKeyUser._id,
      externalUser: { name, email, ...(externalId ? { externalId } : {}) },
    });

    const conversationId = String(conversation._id);
    const ttlMinutes = clampTtlMinutes(req.body.expiryMinutes, 5);
    const expiresAt = Date.now() + ttlMinutes * 60 * 1000;

    const signature = signConversation(conversationId, expiresAt, (conversation as { linkVersion?: number }).linkVersion ?? 0);
    const signedUrl = `${env.FRONTEND_URL}/chat/${conversationId}?signature=${signature}&expiresAt=${expiresAt}`;

    if (!existing) {
      // Same side effects as other conversation types: live list update for
      // the owner's other sessions + `conversation.created` webhook.
      try {
        const populated = await populateMembers(conversation, { viewerId: apiKeyUser._id });
        // Same shape as the conversation list: the guest's name / email as title + peer
        // (without it an open inbox showed "Chat" with a "?" avatar until reload).
        const [withPeer] = await attachDirectPeer([populated as typeof populated & { type: string }], apiKeyUser._id);
        emitNewConversationTo([String(apiKeyUser._id)], withPeer ?? populated);
      } catch { /* socket layer absent */ }
      publishWebhookEvent('conversation.created', { kind: 'conversation', conversationId }, {
        conversationId, type: 'api', createdBy: String(apiKeyUser._id), memberIds: [String(apiKeyUser._id)],
      });
    }

    res.status(existing ? 200 : 201).json({
      success: true,
      data: {
        conversation,
        signedUrl,
        expiresAt,
        existing,
      },
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

export const getSignedChatConversation = async (req: Request, res: Response) => {
  try {
    const { conversationId, expiryMinutes } = req.body;

    if (!conversationId) {
      return res.status(400).json({ success: false, message: 'Conversation ID is required' });
    }

    const apiKeyUser = req.user;
    if (!apiKeyUser) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    // Only the account that created this API conversation may sign links to it.
    if (typeof conversationId !== 'string' || !mongoose.isValidObjectId(conversationId)) {
      return res.status(400).json({ success: false, message: 'Invalid conversation ID' });
    }
    const owned = await Conversation.findOne({ _id: conversationId, type: 'api', createdBy: apiKeyUser._id }, { linkVersion: 1 }).lean();
    if (!owned) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const expiresAt = Date.now() + clampTtlMinutes(expiryMinutes, 5) * 60 * 1000;

    const signature = signConversation(conversationId, expiresAt, owned.linkVersion ?? 0);
    const signedUrl = `${env.FRONTEND_URL}/chat/${conversationId}?signature=${signature}&expiresAt=${expiresAt}`;

    res.status(200).json({
      success: true,
      data: {
        signedUrl,
        expiresAt,
      },
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

// ── Messages (Guest-Facing via Signed URL) ──────────────────────────────────

/**
 * GET /api/public/chat/conversation/:id
 * Conversation details for a signed-link guest — a minimal DTO. Internal
 * fields (createdBy, the guest's stored email, counters, settings, link
 * version, ...) are never exposed to the link holder.
 */
export const getGuestConversation = async (req: Request, res: Response) => {
  try {
    const identity = req.externalUser;
    if (!identity) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Not authenticated' });

    const conversationId = req.params.id as string;
    const conversationDoc = mongoose.isValidObjectId(conversationId)
      ? await Conversation.findById(conversationId).lean()
      : null;

    if (!conversationDoc || !conversationDoc.isActive) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Conversation not found or inactive' });
    }

    // Hydrate the registered "Peer" (the staff/owner on the other side)
    // API conversations have exactly one registered member (the key owner).
    const peerMember = await ConversationParticipant.findOne({ conversationId: conversationDoc._id }, { userId: 1 }).sort({ roleRank: 1, joinedAt: 1 }).lean();

    let peer = null;
    if (peerMember) {
      const peerUser = await User.findById(peerMember.userId).select('name username avatar').lean();
      if (peerUser) {
        peer = {
          _id: peerUser._id,
          name: peerUser.name,
          username: peerUser.username,
          avatar: peerUser.avatar,
        };
      }
    }

    res.json({
      success: true,
      conversation: toGuestConversationDto(conversationDoc, identity, peer),
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/** Fields a signed-link guest may see. */
export const toGuestConversationDto = (
  c: {
    _id: unknown; type: string; title?: string | null | undefined; avatarUrl?: string | null | undefined; isActive: boolean;
    lastMessageAt?: Date | null | undefined; createdAt?: Date | undefined;
  },
  identity: { name: string; guestId: string },
  peer: unknown,
) => ({
  _id: c._id,
  type: c.type,
  title: c.title ?? null,
  avatarUrl: c.avatarUrl ?? null,
  isActive: c.isActive,
  lastMessageAt: c.lastMessageAt ?? null,
  createdAt: c.createdAt ?? null,
  // The guest's own display identity (no email).
  externalUser: { name: identity.name, guestId: identity.guestId },
  peer,
});

/**
 * GET /api/public/chat/conversation/:id/messages
 * Specifically for external guests accessing via signed URL.
 */
export const getGuestMessages = async (req: Request, res: Response) => {
  try {
    const identity = req.externalUser;
    if (!identity) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Not authenticated' });

    const conversationId = req.params.id as string;
    // Validate before casting (the signature middleware also refuses
    // malformed ids; this keeps the handler safe on its own).
    if (!mongoose.isValidObjectId(conversationId) || !(await Conversation.exists({ _id: conversationId }))) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Conversation not found' });
    }
    const convObjId = new mongoose.Types.ObjectId(conversationId);

    const limit = Math.min(parseInt(req.query.limit as string) || 20, PAGINATION.MAX_LIMIT);
    const before = req.query.before as string | undefined;
    const after = req.query.after as string | undefined;
    const around = req.query.around as string | undefined;
    const anchor = req.query.anchor as string | undefined;
    const latest = req.query.latest === 'true';

    // The guest's read cursor (keyed by the stable guestId).
    const readCursor = await ChatReadCursor.findOne(
      { guestId: identity.guestId, conversationId: convObjId },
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
      // Smart initial load for guests
      if (lastReadMsgId) {
        const unreadCount = await ChatMessage.countDocuments({
          conversationId: convObjId,
          senderGuestId: { $ne: identity.guestId },
          createdAt: { $gt: readCursor!.lastReadAt },
        }, { limit: 1 });

        if (unreadCount > 0) {
          result = await loadWithAnchor(conversationId, lastReadMsgId, limit);
        } else {
          result = await loadLatest(conversationId, limit);
        }
      } else {
        result = await loadLatest(conversationId, limit);
      }
    }

    if (!result) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Messages not found' });

    const decorated = await decorateMessages(
      result.messages,
      { guestId: identity.guestId },
    );

    // Guest client drives read advancement via POST .../messages/read — we
    // do not auto-upsert on fetch anymore.

    res.json({
      success: true,
      ...result,
      messages: decorated,
      lastReadMessageId: lastReadMsgId,
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * POST /api/public/chat/conversation/:id/messages
 * Specifically for external guests accessing via signed URL. Same posting
 * policy as members (`postingRefusal`: no replies into system conversations,
 * announcement groups are admin-only).
 */
export const sendGuestMessage = async (req: Request, res: Response) => {
  try {
    const identity = req.externalUser;
    if (!identity) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Not authenticated' });

    const conversationId = req.params.id as string;

    const conversation = mongoose.isValidObjectId(conversationId)
      ? await Conversation.findOne({ _id: conversationId, isActive: true })
      : null;
    if (!conversation) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Inactive conversation' });

    const refusal = ChatActionService.postingRefusal(conversation, undefined);
    if (refusal) return res.status(403).json({ success: false, code: 'FORBIDDEN', message: refusal });

    const validation = validateIncomingMessage(req.body ?? {});
    if (!validation.ok) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', reason: validation.reason });
    }
    const normalized = validation.message;

    if (!conversation.createdBy) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', message: 'Conversation has no owner to bill' });
    }

    // Public link, owner pays: rate limits per guest + the owner's daily guest budget.
    const refusal2 = await guestAllowanceRefusal({ conversationId, guestId: identity.guestId, ownerId: conversation.createdBy });
    if (refusal2) {
      res.set('Retry-After', String(refusal2.retryAfterSec));
      return res.status(refusal2.status).json({ success: false, code: refusal2.code, message: refusal2.message });
    }

    const previewText = buildPreviewText(normalized);

    const outcome = await ChatActionService.saveAndEmitMessage(
      conversationId,
      null,
      identity.name,
      normalized,
      previewText,
      res,
      true,
      String(conversation.createdBy),
      { senderGuestId: identity.guestId },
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
    };

    await ChatActionService.broadcastAndPostProcessMessage(message, conversationId, identity.name, previewText, null, {
      outboxEventId,
      guest: { guestId: identity.guestId, name: identity.name },
    });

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
 * POST /api/public/chat/conversation/:id/messages/read
 *
 * Guest analogue of the internal `markMessagesRead` endpoint. Advances the
 * guest's read cursor (keyed by `guestId`) and broadcasts a
 * `receipts_update` so the internal-user sender(s) flip their "sent" ticks
 * to "read".
 */
export const markGuestMessagesRead = async (req: Request, res: Response) => {
  try {
    const identity = req.externalUser;
    if (!identity) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Not authenticated' });

    const conversationId = req.params.id as string;

    const rawIds = Array.isArray(req.body?.messageIds) ? (req.body.messageIds as unknown[]) : [];
    const messageIds = rawIds
      .filter((x): x is string => typeof x === 'string' && mongoose.isValidObjectId(x))
      .slice(0, 200);

    if (messageIds.length === 0) return res.json({ success: true, markedIds: [] });

    // Cursor-only: advance the guest's cursor to the newest supplied message.
    const { markedIds, lastReadAt, lastReadMessageId } = await markReadUpTo({
      conversationId,
      messageIds,
      identity: { guestId: identity.guestId, externalUserName: identity.name },
    });

    if (markedIds.length === 0) return res.json({ success: true, markedIds: [] });

    try {
      emitChatReceipts(getChatMessagesNamespace(), conversationId, {
        externalUserName: identity.name,
        guestId: identity.guestId,
        messageIds: markedIds,
        readAt: new Date().toISOString(),
        lastReadAt: lastReadAt ? lastReadAt.toISOString() : null,
        lastReadMessageId,
      });
    } catch { /* socket layer absent */ }

    res.json({ success: true, markedIds });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * DELETE /api/public/chat/conversation/:id/messages/:messageId
 * A guest may delete only messages it sent (matched by guestId, never by
 * display name). System messages cannot be deleted.
 */
export const deleteGuestMessage = async (req: Request, res: Response) => {
  try {
    const identity = req.externalUser;
    if (!identity) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Not authenticated' });

    const outcome = await ChatActionService.performDeleteMessage({
      messageId: req.params.messageId as string,
      conversationId: req.params.id as string,
      actor: { kind: 'guest', guestId: identity.guestId },
    });

    if (!outcome.ok) return res.status(outcome.status).json({ success: false, code: outcome.code, message: outcome.message });

    res.json({ success: true, message: outcome.message });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};

/**
 * GET /api/public/chat/conversation/:id/subscription
 *
 * Signature-authenticated: returns the remaining-token summary for the
 * **API-key owner** of this conversation (the party whose pool is charged
 * for every guest send). The guest UI uses this for its header pill in place
 * of `/api/subscription`, which requires a JWT the guest doesn't hold.
 *
 * Response shape mirrors `GET /api/subscription` so the shared
 * `useSubscription` provider can consume either endpoint interchangeably.
 */
export const getGuestSubscription = async (req: Request, res: Response) => {
  try {
    if (!req.externalUser) return res.status(401).json({ success: false, message: 'Not authenticated' });
    const conversation = await Conversation.findById(req.params.id as string, { createdBy: 1 }).lean();
    if (!conversation?.createdBy) {
      return res.status(404).json({ success: false, message: 'Conversation or owner not found' });
    }
    const owner = await User.findById(conversation.createdBy);
    if (!owner) return res.status(404).json({ success: false, message: 'Conversation owner not found' });
    // Guests only learn whether messaging is currently possible — never the
    // owner's balance, plan or pricing.
    const access = await resolveAccess(owner, SERVICE_KEYS.CHAT);
    const funds = access.usable ? await canAfford(owner, SERVICE_KEYS.CHAT, 1) : { ok: false };
    res.json({ success: true, data: { canSend: access.usable && funds.ok } });
  } catch (e: unknown) {
    console.error('[guest chat] availability check failed:', e);
    res.status(500).json({ success: false, message: 'Internal error' });
  }
};
