import type { Socket } from 'socket.io';
import mongoose from 'mongoose';
import { resolveCaller } from '../middleware/auth.middleware.js';
import { isStaff } from '../modules/access/access.service.js';
import { canSignInAt } from '../modules/tenancy/tenancy.service.js';
import { resolveRequestTenant } from '../modules/tenancy/tenancy.middleware.js';
import { Conversation } from '../modules/chat/models/chat.model.js';
import { verifyConversationSignature } from '../utils/signature.util.js';
import { verifiedGuestIssueIds } from '../modules/support/issueAccess.js';
import type { NamespaceAccess, SocketData, SocketErrorCode } from './events.js';

/**
 * Socket.io handshake authentication — the socket equivalent of
 * `isAuthenticated` / `optionalAuthenticate` + `attachTenant`.
 *
 * Handshake `auth` fields (all optional):
 *   token           — access JWT (same rules as HTTP: valid session, active user)
 *   portal          — reseller portal code (X-Reseller equivalent)
 *   signature, expiresAt, conversationId — signed chat link (guest)
 *   guestIssues     — "issueId:token,..." guest support tickets
 *
 * A token that is present but invalid is always rejected (even on public
 * namespaces) with `connect_error.data.code = 'UNAUTHORIZED'`, so the client
 * knows to refresh it instead of silently running anonymous.
 */

export const socketError = (code: SocketErrorCode, message: string) =>
  Object.assign(new Error(message), { data: { code } });

const str = (v: unknown, max = 4096): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;

const anonymous = (): SocketData => ({ userId: null, userName: 'Guest', role: null, sessionId: null, isGuest: true });

export const authenticateHandshake = (access: NamespaceAccess) =>
  async (socket: Socket, next: (err?: Error) => void) => {
    try {
      const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
      const token = str(auth.token);
      const data = anonymous();

      // 1. Registered user
      if (token) {
        let result: Awaited<ReturnType<typeof resolveCaller>>;
        try {
          result = await resolveCaller(token);
        } catch (err) {
          const expired = (err as Error)?.name === 'TokenExpiredError';
          return next(expired ? socketError('TOKEN_EXPIRED', 'Access token expired') : socketError('UNAUTHORIZED', 'Invalid token'));
        }
        if ('error' in result) return next(socketError('UNAUTHORIZED', result.error));
        const tenant = await resolveRequestTenant(auth.portal);
        if (tenant && !isStaff(result.user) && !canSignInAt(result.user, tenant)) {
          return next(socketError('WRONG_PORTAL', 'This account belongs to another provider’s portal'));
        }
        socket.data = {
          ...data,
          userId:    String(result.user._id),
          userName:  result.user.name,
          role:      result.user.role,
          sessionId: String(result.session._id),
          isGuest:   false,
          user:      result.user,
        } satisfies SocketData;
        return next();
      }

      if (access === 'user') return next(socketError('UNAUTHORIZED', 'Authentication required'));

      // 2. Scoped guest credentials
      if (access === 'guestable') {
        const signature = str(auth.signature, 256);
        const convId = str(auth.conversationId, 64);
        const expiresAt = Number(auth.expiresAt);
        if (signature && convId) {
          if (!mongoose.isValidObjectId(convId)) return next(socketError('UNAUTHORIZED', 'Invalid or expired signature'));
          const conversation = await Conversation.findById(convId).select('externalUser linkVersion').lean();
          // The link version is part of the signature: revoked links fail here.
          if (!verifyConversationSignature(convId, signature, expiresAt, conversation?.linkVersion ?? 0)) {
            return next(socketError('UNAUTHORIZED', 'Invalid or expired signature'));
          }
          if (!conversation) return next(socketError('NOT_FOUND', 'Conversation not found'));
          data.userName = conversation.externalUser?.name || 'Guest';
          data.allowedConversationId = convId;
        }
        const guestIssueIds = verifiedGuestIssueIds(auth.guestIssues);
        if (guestIssueIds.length) data.guestIssueIds = guestIssueIds;
        if (!data.allowedConversationId && !data.guestIssueIds) {
          return next(socketError('UNAUTHORIZED', 'Authentication required'));
        }
      }

      // 3. Public namespaces continue anonymously.
      socket.data = data;
      next();
    } catch (err) {
      console.error('[socket auth] handshake failed:', err);
      next(socketError('UNAUTHORIZED', 'Authentication failed'));
    }
  };
