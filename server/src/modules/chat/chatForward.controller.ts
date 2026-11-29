// ─────────────────────────────────────────────────────────────────────────────
// POST /api/chat/messages/:messageId/forward
// Body: { conversationIds: string[] (1..5, unique), note?: string (≤1000) }
//
// Flow:
//   1. Source must be readable by the caller (member of its conversation) and
//      forwardable (not deleted, not system, not longtext/chatbot template).
//   2. EVERY target is validated before anything is written (member, active,
//      allowed to post — announcement groups, system conversations). Any
//      invalid target → 4xx and nothing is sent.
//   3. Each target is then sent through the normal send path
//      (ChatActionService.saveAndEmitMessage → billing, socket fan-out, unread,
//      webhooks). Each send is its own transaction (that is where metering
//      lives), so a mid-way billing failure is reported per target rather
//      than rolled back across targets.
//
// Privacy: the copy carries `forwarded: true` + `forwardCount`; the source
// conversation / original sender are never stored on it. `forwardedFromMessageId`
// is kept server-side only (select: false, stripped from toObject/toJSON).
// ─────────────────────────────────────────────────────────────────────────────

import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../../core/http/error.middleware.js';
import { parse } from '../../core/http/handler.js';
import { requireAuthUser } from '../../interfaces/auth.interface.js';
import { ChatMessage, Conversation, ConversationParticipant } from './models/chat.model.js';
import { validateIncomingMessage, buildPreviewText } from './services/contentTypeValidator.js';
import * as ChatActionService from './services/chatAction.service.js';

const bodySchema = z.object({
  conversationIds: z.array(z.string().refine((s) => mongoose.isValidObjectId(s), 'Invalid conversation id'))
    .min(1).max(5)
    .refine((a) => new Set(a).size === a.length, 'conversationIds must be unique'),
  note: z.string().trim().min(1).max(1000).optional(),
}).strict();

const NON_FORWARDABLE = new Set(['system', 'longtext', 'chatbot_template', 'bot']);

export interface ForwardTargetResult {
  conversationId: string;
  ok: boolean;
  messageId?: string;
  noteMessageId?: string;
  error?: string;
}

/**
 * Billing writes its refusal (402 etc.) straight to `res`. For multi-target
 * sends we hand it a capturing stand-in so one target's refusal becomes that
 * target's error instead of ending the HTTP response.
 */
const captureRes = () => {
  const captured: { status: number; body: unknown } = { status: 200, body: null };
  const shim = {
    headersSent: false,
    status(code: number) { captured.status = code; return shim; },
    json(body: unknown) { captured.body = body; shim.headersSent = true; return shim; },
    setHeader() { return shim; },
  };
  return { shim, captured };
};

export const forwardMessage = async (req: Request, res: Response) => {
  try {
    const user = requireAuthUser(req);
    const userId = user._id;
    const messageId = req.params.messageId as string;
    const { conversationIds, note } = parse(bodySchema, req.body ?? {});

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    const source = await ChatMessage.findById(messageId).lean();
    // Same 404 for "missing" and "not yours to read" — no existence oracle.
    if (!source || !(await ConversationParticipant.exists({ conversationId: source.conversationId, userId }))) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    if (source.isSystem || NON_FORWARDABLE.has(source.contentType)) {
      return res.status(422).json({ success: false, message: 'This message cannot be forwarded' });
    }

    // Rebuild the content through the normal validator (same rules as a send).
    const validation = validateIncomingMessage({
      contentType: source.contentType,
      text: source.text,
      attachments: source.attachments,
      ...(source.emoji !== undefined && { emoji: source.emoji }),
      ...(source.contact && { contact: source.contact }),
      ...(source.location && { location: source.location }),
      ...(source.date && { date: source.date }),
      ...(source.event && { event: source.event }),
    } as never);
    if (!validation.ok) {
      return res.status(422).json({ success: false, message: 'This message cannot be forwarded', reason: validation.reason });
    }
    const normalized = validation.message;
    const previewText = buildPreviewText(normalized);
    const meterInput = normalized.text || normalized.emoji || '';

    // ── Validate every target before writing anything ──────────────────────
    const targetIds = conversationIds.map((id) => new mongoose.Types.ObjectId(id));
    const [memberships, convs] = await Promise.all([
      ConversationParticipant.find({ conversationId: { $in: targetIds }, userId }, { conversationId: 1, role: 1 }).lean(),
      Conversation.find({ _id: { $in: targetIds }, isActive: true }, { type: 1, settings: 1 }).lean(),
    ]);
    const roleByConv = new Map(memberships.map((m) => [String(m.conversationId), m.role]));
    const convById = new Map(convs.map((c) => [String(c._id), c]));
    const invalid: ForwardTargetResult[] = [];
    for (const id of conversationIds) {
      const conv = convById.get(id);
      const role = roleByConv.get(id);
      if (!conv || !role) { invalid.push({ conversationId: id, ok: false, error: 'Conversation not found' }); continue; }
      const refusal = ChatActionService.postingRefusal(conv, role);
      if (refusal) invalid.push({ conversationId: id, ok: false, error: refusal });
    }
    if (invalid.length) {
      const allNotFound = invalid.every((r) => r.error === 'Conversation not found');
      return res.status(allNotFound ? 404 : 403).json({ success: false, message: 'Some targets cannot receive this message', results: invalid });
    }

    // ── Send ───────────────────────────────────────────────────────────────
    const forwardCount = (source.forwardCount ?? 0) + 1;
    const results: ForwardTargetResult[] = [];
    for (const conversationId of conversationIds) {
      const { shim, captured } = captureRes();
      const out = await ChatActionService.saveAndEmitMessage(
        conversationId, userId, user.name, normalized, previewText, meterInput, shim,
        false, null,
        { forwarded: true, forwardCount, forwardedFromMessageId: source._id },
      );
      if (!out.ok) {
        const body = (captured.body ?? out.body) as { message?: string; code?: string } | null;
        results.push({ conversationId, ok: false, error: body?.message ?? body?.code ?? `HTTP ${captured.status || out.status}` });
        continue;
      }
      await ChatActionService.broadcastAndPostProcessMessage(out.message, conversationId, user.name, previewText, userId, { outboxEventId: out.outboxEventId });
      const result: ForwardTargetResult = { conversationId, ok: true, messageId: String(out.message._id) };

      if (note) {
        const noteMsg = { contentType: 'text' as const, text: note, attachments: [] as string[] };
        const noteRes = captureRes();
        const n = await ChatActionService.saveAndEmitMessage(conversationId, userId, user.name, noteMsg, note.slice(0, 200), note, noteRes.shim);
        if (n.ok) {
          await ChatActionService.broadcastAndPostProcessMessage(n.message, conversationId, user.name, note.slice(0, 200), userId, { outboxEventId: n.outboxEventId });
          result.noteMessageId = String(n.message._id);
        }
      }
      results.push(result);
    }

    const okCount = results.filter((r) => r.ok).length;
    res.status(okCount === results.length ? 201 : okCount > 0 ? 207 : 402).json({
      success: okCount === results.length,
      forwarded: okCount,
      results,
    });
  } catch (e: unknown) {
    sendError(res, e, req);
  }
};
