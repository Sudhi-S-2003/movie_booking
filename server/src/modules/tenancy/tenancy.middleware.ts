import type { RequestHandler } from 'express';
import { User } from '../../models/user.model.js';
import { UserRole, UserStatus } from '../../constants/enums.js';
import { DEFAULT_RESELLER_CODE } from './tenancy.constants.js';

/**
 * Resolves the reseller portal for every API request from the
 * `X-Reseller: <code>` header the web app sends (derived from its URL,
 * `/<code>/...`). Missing or unknown codes resolve to the default reseller.
 * The resolved code is echoed back in `X-Reseller-Resolved`, so the client
 * can redirect an unknown portal to the default one.
 */
export interface RequestTenant {
  id: string;
  code: string;
  name: string;
  role: string;
  isDefault: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    tenant?: RequestTenant;
  }
}

export const TENANT_HEADER = 'x-reseller';
const TTL_MS = 30_000;
const cache = new Map<string, { at: number; tenant: RequestTenant | null }>();

export const invalidateTenantCache = () => cache.clear();

const lookup = async (code: string): Promise<RequestTenant | null> => {
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.tenant;
  const doc = await User.findOne({
    resellerCode: code,
    role: { $in: [UserRole.RESELLER, UserRole.SUPER_ADMIN] },
    status: UserStatus.ACTIVE,
  }).select('_id role resellerCode brandName name').lean();
  const tenant = doc
    ? { id: String(doc._id), code, name: doc.brandName || doc.name, role: doc.role, isDefault: doc.role === UserRole.SUPER_ADMIN }
    : null;
  cache.set(code, { at: Date.now(), tenant });
  return tenant;
};

export const attachTenant: RequestHandler = async (req, res, next) => {
  try {
    const raw = req.headers[TENANT_HEADER];
    const code = (typeof raw === 'string' ? raw : '').trim().toLowerCase().slice(0, 40);
    const tenant = (code && (await lookup(code))) || (await lookup(DEFAULT_RESELLER_CODE));
    if (tenant) {
      req.tenant = tenant;
      res.setHeader('X-Reseller-Resolved', tenant.code);
    }
    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Resolve a portal code the same way `attachTenant` does for HTTP (unknown or
 * missing → default reseller). Used by the socket handshake.
 */
export const resolveRequestTenant = async (raw: unknown): Promise<RequestTenant | null> => {
  const code = (typeof raw === 'string' ? raw : '').trim().toLowerCase().slice(0, 40);
  return (code && (await lookup(code))) || (await lookup(DEFAULT_RESELLER_CODE));
};
