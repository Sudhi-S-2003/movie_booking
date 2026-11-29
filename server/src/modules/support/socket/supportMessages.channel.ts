import type { Namespace } from 'socket.io';
import { Issue } from '../support.model.js';
import { hasPermission } from '../../access/access.service.js';
import { Permission } from '../../access/access.constants.js';
import { onEvent, objectId, allow, deny, LIMITS } from '../../../socket/guards.js';
import { rooms, type SocketData } from '../../../socket/events.js';

/**
 * Support / Messages channel — per-ticket room `issue:<issueId>`.
 *
 * Handshake: signed-in user, or a guest holding per-ticket guest tokens
 * (`auth.guestIssues`, same HMAC token as the `x-guest-token` header).
 * Join rule mirrors HTTP `canAccessIssue`: support staff (support.manage),
 * the ticket owner, or the guest whose token covers this ticket.
 */
export const canJoinIssue = async (data: SocketData, issueId: string): Promise<boolean> => {
  if (data.user && hasPermission(data.user, Permission.SUPPORT_MANAGE)) return true;
  if (data.guestIssueIds?.includes(issueId)) return !!(await Issue.exists({ _id: issueId, isGuest: true }));
  if (!data.userId) return false;
  return !!(await Issue.exists({ _id: issueId, userId: data.userId }));
};

export const registerSupportMessagesHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const data = socket.data as SocketData;

    onEvent(socket, 'join_issue', objectId, async (issueId, ack) => {
      if (!(await canJoinIssue(data, issueId))) return deny(ack, 'FORBIDDEN');
      if (!socket.connected) return;
      await socket.join(rooms.issue(issueId));
      allow(ack);
    }, LIMITS.join);

    onEvent(socket, 'leave_issue', objectId, async (issueId) => {
      await socket.leave(rooms.issue(issueId));
    }, LIMITS.join);
  });
};


/** Minimal shape required to emit a support reply over the wire. */
export interface WireReply {
  _id:         unknown;
  issueId:     unknown;
  senderId?:   unknown;
  senderName:  string;
  senderRole:  string;
  text:        string;
  attachments: unknown[];
  createdAt:   unknown;
  [key: string]: unknown;
}

/** New reply persisted — broadcast to everyone in the issue room. */
export const emitNewReply = (namespace: Namespace, issueId: string, message: WireReply) => {
  namespace.to(rooms.issue(issueId)).emit('new_reply', message);
};

/** Status field changed (OPEN → IN_PROGRESS → ...). */
export const emitStatusChange = (namespace: Namespace, issueId: string, status: string) => {
  namespace.to(rooms.issue(issueId)).emit('status_changed', { issueId, status });
};

/**
 * Read-receipt fan-out so the *sender's* tick UI can flip from sent → read
 * without polling. Skipped for the actor themselves on the client side.
 */
export const emitReceipts = (
  namespace: Namespace,
  issueId: string,
  payload: { userId?: string; guest?: boolean; messageIds: string[] },
) => {
  namespace.to(rooms.issue(issueId)).emit('receipts_update', { issueId, ...payload });
};
