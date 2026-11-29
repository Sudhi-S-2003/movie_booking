/**
 * Who may manage a bot: its owner, staff (super admin / admin), or a reseller
 * whose subtree contains the owner. Everyone else gets a 404 (no existence leak).
 */
import mongoose from 'mongoose';
import { Errors } from '../../core/http/errors.js';
import { UserRole } from '../../constants/enums.js';
import { isInSubtree, isStaff } from '../access/access.service.js';
import { User } from '../../models/user.model.js';
import { Bot } from './models/bot.model.js';

export interface Actor { _id: mongoose.Types.ObjectId; role: string; name?: string; email?: string }

export const canManageOwner = async (actor: Actor, ownerId: unknown): Promise<boolean> => {
  if (String(actor._id) === String(ownerId)) return true;
  if (isStaff(actor as { role: (typeof UserRole)[keyof typeof UserRole] })) return true;
  if (actor.role !== UserRole.RESELLER) return false;
  const owner = await User.findById(ownerId).select('ancestors').lean();
  return !!owner && isInSubtree(actor, { ancestors: (owner.ancestors ?? []) as never });
};

export const loadBot = async (actor: Actor, id: unknown) => {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id)) throw Errors.notFound('Bot');
  const bot = await Bot.findById(id);
  if (!bot || !(await canManageOwner(actor, bot.ownerId))) throw Errors.notFound('Bot');
  return bot;
};
