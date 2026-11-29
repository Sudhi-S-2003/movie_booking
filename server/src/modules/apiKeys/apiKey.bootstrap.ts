import type mongoose from 'mongoose';
import { env } from '../../env.js';
import { ApiKey } from './apiKey.model.js';
import { ApiServiceCategory } from '../../constants/enums.js';
import { hashSecret, verifySecret } from './apiKey.crypto.js';

/**
 * A chat API key whose values come from the environment (CHAT_API_KEY /
 * CHAT_API_SECRET), owned by the protected super admin (unlimited wallet).
 *
 * Runs on every start, after the super admin exists. So the key survives a
 * staging reset (which drops every key) and the services that use it (e.g. the
 * portfolio's contact form) never need new credentials. Idempotent: an existing
 * key with the same id is re-pointed at the super admin, un-revoked, and its
 * secret re-hashed only when the configured secret changed.
 *
 * Does nothing when either value is unset.
 */
export const ensureConfiguredChatKey = async (superAdminId: mongoose.Types.ObjectId): Promise<void> => {
  const keyId = env.CHAT_API_KEY;
  const secret = env.CHAT_API_SECRET;
  if (!keyId || !secret) return;

  const existing = await ApiKey.findOne({ keyId }).select('+secretHash userId revokedAt category');
  if (existing) {
    const sameOwner = String(existing.userId) === String(superAdminId);
    const sameSecret = await verifySecret(secret, existing.secretHash);
    if (sameOwner && sameSecret && !existing.revokedAt && existing.category === ApiServiceCategory.CHAT) return;
    existing.set({
      userId: superAdminId,
      category: ApiServiceCategory.CHAT,
      ...(sameSecret ? {} : { secretHash: await hashSecret(secret) }),
    });
    existing.set('revokedAt', undefined);
    await existing.save();
    console.log('🔑 Configured chat API key updated');
    return;
  }

  await ApiKey.create({
    userId: superAdminId,
    name: 'Configured chat key (CHAT_API_KEY)',
    category: ApiServiceCategory.CHAT,
    keyId,
    secretHash: await hashSecret(secret),
  });
  console.log('🔑 Configured chat API key created');
};
