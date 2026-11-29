// ─────────────────────────────────────────────────────────────────────────────
// guestIdentity.service
//
// Signed-link guests (API conversations) have no account. Their identity is
// a stable `guestId` derived from the conversation id (HMAC under the server
// signing key) and stored on `conversation.externalUser.guestId` on the first
// signed request. It keys the guest's read cursor, longtext uploads and
// message ownership; the display name (`externalUser.name`) is cosmetic and
// may be missing.
// ─────────────────────────────────────────────────────────────────────────────

import { Conversation } from '../models/chat.model.js';
import { deriveGuestId } from '../../../utils/signature.util.js';

export const GUEST_FALLBACK_NAME = 'Guest';

export const ensureGuestId = async (conversation: {
  _id: unknown;
  externalUser?: { guestId?: string | null } | null;
}): Promise<string> => {
  const existing = conversation.externalUser?.guestId;
  if (existing) return existing;
  const guestId = deriveGuestId(String(conversation._id));
  await Conversation.updateOne(
    { _id: conversation._id, 'externalUser.guestId': { $exists: false } },
    { $set: { 'externalUser.guestId': guestId } },
  );
  return guestId;
};
