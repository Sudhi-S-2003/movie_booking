// ─────────────────────────────────────────────────────────────────────────────
// webhook.scope — which endpoints may receive an event.
//
// An endpoint only receives events about resources its OWNER account can
// access, using the platform's existing access rules (modules/access):
//
//   conversation  owner is a member (ConversationParticipant), or the owner
//                 is a reseller whose subtree contains the conversation's
//                 creator (isInSubtree).
//   ticket        owner opened the ticket, or holds support.manage
//                 (support staff), or is a reseller whose subtree contains
//                 the ticket's opener.
//
// Cost per event is constant in group size: one endpoint query, one owner
// query, one membership query restricted to the endpoint owners, one lookup
// of the creator/opener — never a scan of the member list.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose from 'mongoose';
import { Conversation, ConversationParticipant } from '../chat/models/chat.model.js';
import { Issue } from '../support/support.model.js';
import { User } from '../../models/user.model.js';
import { hasPermission, isInSubtree } from '../access/access.service.js';
import { Permission } from '../access/access.constants.js';
import { UserRole, UserStatus } from '../../constants/enums.js';
import { WebhookEndpoint } from './webhook.models.js';
import type { WebhookEventName, WebhookScope } from './webhook.events.js';

interface OwnerLite {
  _id: mongoose.Types.ObjectId;
  role: string;
  permissions?: string[];
  status: string;
  ancestors?: mongoose.Types.ObjectId[];
}

/**
 * Pure decision: may `owner` receive events about a resource whose
 * principal (conversation creator / ticket opener) is `principal`?
 * `isMember` covers direct membership; staff only applies to tickets.
 */
export const ownerMayReceive = (args: {
  owner: OwnerLite;
  scopeKind: WebhookScope['kind'];
  isMember: boolean;
  principal: { _id: unknown; ancestors?: unknown[] } | null;
}): boolean => {
  const { owner, scopeKind, isMember, principal } = args;
  if (owner.status !== UserStatus.ACTIVE) return false;
  if (isMember) return true;
  if (scopeKind === 'ticket' && hasPermission(owner as never, Permission.SUPPORT_MANAGE)) return true;
  if (owner.role === UserRole.RESELLER && principal) {
    return isInSubtree(owner, { ancestors: (principal.ancestors ?? []) as mongoose.Types.ObjectId[] });
  }
  return false;
};

export interface ResolvedEndpoint {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
}

/** Active endpoints subscribed to `event` whose owners may see `scope`. */
export const resolveEndpointsForEvent = async (
  event: WebhookEventName,
  scope: WebhookScope,
): Promise<ResolvedEndpoint[]> => {
  const endpoints = await WebhookEndpoint.find({ events: event, active: true }, { _id: 1, ownerId: 1 }).lean();
  if (endpoints.length === 0) return [];

  const ownerIds = [...new Set(endpoints.map((e) => String(e.ownerId)))].map((id) => new mongoose.Types.ObjectId(id));
  const owners = await User.find(
    { _id: { $in: ownerIds } },
    { role: 1, permissions: 1, status: 1, ancestors: 1 },
  ).lean<OwnerLite[]>();

  let memberSet = new Set<string>();
  let principal: { _id: unknown; ancestors?: unknown[] } | null = null;

  if (scope.kind === 'conversation') {
    if (!mongoose.isValidObjectId(scope.conversationId)) return [];
    const convId = new mongoose.Types.ObjectId(scope.conversationId);
    const [conv, members] = await Promise.all([
      Conversation.findById(convId, { createdBy: 1 }).lean(),
      ConversationParticipant.find({ conversationId: convId, userId: { $in: ownerIds } }, { userId: 1, _id: 0 }).lean(),
    ]);
    if (!conv) return [];
    memberSet = new Set(members.map((m) => String(m.userId)));
    if (conv.createdBy) principal = await User.findById(conv.createdBy, { ancestors: 1 }).lean();
  } else {
    if (!mongoose.isValidObjectId(scope.ticketId)) return [];
    const issue = await Issue.findById(scope.ticketId, { userId: 1 }).lean();
    if (!issue) return [];
    if (issue.userId) {
      memberSet = new Set([String(issue.userId)]); // the opener "is a member" of their ticket
      principal = await User.findById(issue.userId, { ancestors: 1 }).lean();
    }
  }

  const allowed = new Set(
    owners
      .filter((o) => ownerMayReceive({ owner: o, scopeKind: scope.kind, isMember: memberSet.has(String(o._id)), principal }))
      .map((o) => String(o._id)),
  );
  return endpoints
    .filter((e) => allowed.has(String(e.ownerId)))
    .map((e) => ({ _id: e._id as mongoose.Types.ObjectId, ownerId: e.ownerId as mongoose.Types.ObjectId }));
};
