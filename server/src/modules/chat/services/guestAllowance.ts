import mongoose from 'mongoose';
import { env } from '../../../env.js';
import { ChatMessage } from '../models/chat.model.js';
import { BillingAccount, UsageRecord } from '../../billing/billing.models.js';

/**
 * Guest-link chats are billed to the conversation owner, and the link sits on
 * a public page (e.g. a website contact form). These limits stop a script from
 * spending the owner's money:
 *
 *   per guest conversation   GUEST_CHAT_PER_MINUTE (300, burst) and GUEST_CHAT_PER_HOUR (10,000, rolling hour)
 *                            (generous: a real visitor never gets near them; scripts do)
 *   per owner                BillingAccount.guestDailyCap: total guest-chat spend per IST day (off until the owner sets it)
 *
 * Checked before anything is saved or billed. Returns a refusal to send as-is,
 * or null when the message may go through.
 */
export interface GuestRefusal { status: 429; code: string; message: string; retryAfterSec: number }

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
/** Start of the current day in India (UTC instant). */
export const startOfIstDay = (now = Date.now()): Date => {
  const ist = new Date(now + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
};

export const guestAllowanceRefusal = async (args: {
  conversationId: string;
  guestId: string | undefined;
  ownerId: unknown;
}): Promise<GuestRefusal | null> => {
  const now = Date.now();
  const conversationId = new mongoose.Types.ObjectId(args.conversationId);

  if (args.guestId) {
    // Served by { conversationId, senderGuestId, createdAt }.
    const [lastMinute, lastHour] = await Promise.all([
      ChatMessage.countDocuments({ conversationId, senderGuestId: args.guestId, createdAt: { $gte: new Date(now - 60_000) } }),
      ChatMessage.countDocuments({ conversationId, senderGuestId: args.guestId, createdAt: { $gte: new Date(now - 3_600_000) } }),
    ]);
    if (lastMinute >= env.GUEST_CHAT_PER_MINUTE) {
      return { status: 429, code: 'RATE_LIMITED', message: 'You are sending messages too quickly. Please wait a moment.', retryAfterSec: 60 };
    }
    if (lastHour >= env.GUEST_CHAT_PER_HOUR) {
      return { status: 429, code: 'RATE_LIMITED', message: 'This chat has reached its hourly message limit. Please try again a little later.', retryAfterSec: 600 };
    }
  }

  const ownerId = new mongoose.Types.ObjectId(String(args.ownerId));
  const account = await BillingAccount.findOne({ userId: ownerId }).select('guestDailyCap isUnlimited').lean();
  if (account && !account.isUnlimited && account.guestDailyCap !== null && account.guestDailyCap !== undefined) {
    // Served by { userId, source.channel, createdAt }.
    const [spent] = await UsageRecord.aggregate<{ total: number }>([
      { $match: { userId: ownerId, 'source.channel': 'guest', createdAt: { $gte: startOfIstDay(now) } } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]);
    if ((spent?.total ?? 0) >= account.guestDailyCap) {
      const secondsToMidnight = Math.max(60, Math.ceil((startOfIstDay(now).getTime() + 86_400_000 - now) / 1000));
      return { status: 429, code: 'GUEST_BUDGET_REACHED', message: 'This chat is unavailable for the rest of today. Please try again tomorrow.', retryAfterSec: secondsToMidnight };
    }
  }
  return null;
};
