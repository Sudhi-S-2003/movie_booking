import type { Namespace } from 'socket.io';
import { rooms, type SocketData } from '../../../socket/events.js';
import { hasPermission } from '../../access/access.service.js';
import { Permission } from '../../access/access.constants.js';
import { getSupportListNamespace } from '../../../socket/index.js';

/**
 * Support / List channel — user-scoped badge + list events.
 *
 * Signed-in users only. Rooms: the auto-joined `user:<userId>`, plus
 * `support:staff` for agents with support.manage (so new tickets and customer
 * replies reach every agent's queue live). No client → server events.
 *
 * Events emitted: unread_changed, issue_updated
 */
export const registerSupportListHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const data = socket.data as SocketData;
    if (data.user && hasPermission(data.user, Permission.SUPPORT_MANAGE)) socket.join(rooms.supportStaff);
  });
};

/**
 * Ticket activity (created / replied / status changed): refresh the owner's
 * list and every agent's queue. Best-effort.
 */
export const emitSupportActivity = (issue: { _id: unknown; userId?: unknown; status?: string }) => {
  const ns = getSupportListNamespace();
  const payload = { issueId: String(issue._id), status: issue.status, lastActivityAt: new Date().toISOString() };
  const targets = [rooms.supportStaff, ...(issue.userId ? [rooms.user(String(issue.userId))] : [])];
  ns.to(targets).emit('issue_updated', payload);
  ns.to(targets).emit('unread_changed', { issueId: payload.issueId, count: -1 });
};

/**
 * Push an unread-count delta for a specific issue to a specific user.
 */
export const emitUnreadChanged = (
  namespace: Namespace,
  userId: string,
  payload: { issueId: string; count: number; lastReadMessageId?: string | null },
) => {
  namespace.to(rooms.user(userId)).emit('unread_changed', payload);
};

/**
 * Notify a user that one of their visible tickets had activity.
 */
export const emitIssueListUpdated = (
  namespace: Namespace,
  userId: string,
  payload: { issueId: string; lastActivityAt?: string; status?: string },
) => {
  namespace.to(rooms.user(userId)).emit('issue_updated', payload);
};
