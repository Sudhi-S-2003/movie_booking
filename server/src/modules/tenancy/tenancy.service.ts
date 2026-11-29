import { User } from '../../models/user.model.js';
import { UserRole, UserStatus } from '../../constants/enums.js';
import type { IUser } from '../../interfaces/models.interface.js';
import { DEFAULT_RESELLER_CODE } from './tenancy.constants.js';

/**
 * Tenancy = which reseller portal an account belongs to.
 *
 *  - Every customer (role `user`) belongs to exactly one reseller: its
 *    `parentId`. Customers without a reseller code at signup belong to the
 *    default reseller — the protected super admin (code "platform").
 *  - A reseller's own portal is `/<its code>`; it may also sign in at its
 *    parent's portal.
 *  - Staff (super admin / admin) sign in at the default portal.
 */

type Tenantish = Pick<IUser, '_id' | 'role' | 'parentId' | 'ancestors' | 'resellerCode'>;

export interface Tenant {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
}

const toTenant = (u: Pick<IUser, '_id' | 'role' | 'resellerCode' | 'brandName' | 'name'>): Tenant => ({
  id: String(u._id),
  code: u.resellerCode ?? DEFAULT_RESELLER_CODE,
  name: u.brandName || u.name,
  isDefault: u.role === UserRole.SUPER_ADMIN,
});

/** Active reseller (or the default reseller) for a portal code; null when unknown. */
export const resolveTenant = async (code: string | undefined | null) => {
  const normalized = (code ?? '').trim().toLowerCase() || DEFAULT_RESELLER_CODE;
  const doc = await User.findOne({
    resellerCode: normalized,
    role: { $in: [UserRole.RESELLER, UserRole.SUPER_ADMIN] },
    status: UserStatus.ACTIVE,
  });
  return doc ? { doc, tenant: toTenant(doc) } : null;
};

export const getDefaultReseller = async () => User.findOne({ role: UserRole.SUPER_ADMIN, isProtected: true });

/**
 * The portal an account should use: resellers → their own portal;
 * customers → their reseller's; staff → the default portal.
 */
export const homeTenantCode = async (user: Tenantish): Promise<string> => {
  if (user.role === UserRole.RESELLER && user.resellerCode) return user.resellerCode;
  if (user.role === UserRole.USER && user.parentId) {
    const parent = await User.findById(user.parentId).select('resellerCode role').lean();
    if (parent?.resellerCode) return parent.resellerCode;
  }
  return DEFAULT_RESELLER_CODE;
};

/**
 * May `user` sign in through the portal of `tenantDoc`?
 *  - default portal: staff, resellers directly under the platform, and the
 *    default reseller's own customers;
 *  - a reseller's portal: that reseller itself and accounts in its subtree.
 */
export const canSignInAt = (user: Tenantish, tenant: { id: string; role: string }): boolean => {
  const tenantId = tenant.id;
  if (tenant.role === UserRole.SUPER_ADMIN) {
    if (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN) return true;
    return !user.parentId || String(user.parentId) === tenantId;
  }
  if (String(user._id) === tenantId) return true;
  return (user.ancestors ?? []).some((a) => String(a) === tenantId);
};

export const tenantForDisplay = toTenant;
