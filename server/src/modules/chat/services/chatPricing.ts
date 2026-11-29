import type { ClientSession } from 'mongoose';
import { Conversation } from '../models/chat.model.js';
import { CHAT_TIERS } from '../../catalog/catalog.registry.js';

/**
 * Which chat price tier a message is billed at, from the conversation it is
 * sent in. Bigger groups cost more per unit (each message fans out to more
 * members); guest-link chats are cheapest. Prices live in the catalog
 * (service `chat` → priceTiers), so admins can change them without a deploy.
 *
 *   direct / bot            → direct
 *   api (guest link)        → guest
 *   group: < 5 members      → group-lt5
 *          < 25             → group-lt25
 *          < 100            → group-lt100
 *          < 500            → group-lt500
 *          500+             → group-500
 *
 * Groups: the tier is FIXED FOR THE MONTH (IST calendar month). The first
 * message of a month records the tier from the group's size at that moment;
 * every message that month uses it. Prices stay predictable, members joining
 * mid-month don't change them, and splitting a group gains nothing.
 */
export const chatPriceTier = (type: string | undefined, participantCount = 0): string => {
  if (type === 'api') return CHAT_TIERS.GUEST;
  if (type !== 'group') return CHAT_TIERS.DIRECT;
  if (participantCount < 5) return CHAT_TIERS.GROUP_LT5;
  if (participantCount < 25) return CHAT_TIERS.GROUP_LT25;
  if (participantCount < 100) return CHAT_TIERS.GROUP_LT100;
  if (participantCount < 500) return CHAT_TIERS.GROUP_LT500;
  return CHAT_TIERS.GROUP_500;
};

/** 'YYYY-MM' of the calendar month in India. */
export const istMonth = (at = new Date()): string => {
  const ist = new Date(at.getTime() + 5.5 * 3_600_000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Tier for a conversation by id (one indexed read; joins the caller's transaction). */
export const chatPriceTierFor = async (conversationId: string, session?: ClientSession | null): Promise<string> => {
  const c = await Conversation.findById(conversationId, { type: 1, participantCount: 1, priceTierLock: 1 })
    .session(session ?? null)
    .lean<{ type?: string; participantCount?: number; priceTierLock?: { tier?: string; period?: string } }>();
  if (c?.type !== 'group') return chatPriceTier(c?.type, c?.participantCount ?? 0);

  const period = istMonth();
  if (c.priceTierLock?.period === period && c.priceTierLock.tier) return c.priceTierLock.tier;

  // First message of the month: record the tier from today's size. The
  // condition makes concurrent first messages agree on one value.
  const tier = chatPriceTier('group', c.participantCount ?? 0);
  await Conversation.updateOne(
    { _id: conversationId, 'priceTierLock.period': { $ne: period } },
    { $set: { priceTierLock: { tier, period } } },
    session ? { session } : {},
  );
  const locked = await Conversation.findById(conversationId, { priceTierLock: 1 })
    .session(session ?? null)
    .lean<{ priceTierLock?: { tier?: string; period?: string } }>();
  return locked?.priceTierLock?.period === period && locked.priceTierLock.tier ? locked.priceTierLock.tier : tier;
};
