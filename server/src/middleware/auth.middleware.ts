import type { Request, Response, NextFunction, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import { User } from '../models/user.model.js';
import { Session } from '../modules/auth/models/session.model.js';
import { UserRole, UserStatus } from '../constants/enums.js';
import type { JwtPayload } from '../interfaces/auth.interface.js';
import { requireRole } from '../modules/access/access.middleware.js';
import { Permission } from '../modules/access/access.constants.js';
import { hasPermission, isStaff } from '../modules/access/access.service.js';
import { canSignInAt, homeTenantCode } from '../modules/tenancy/tenancy.service.js';

// Single source of truth for "who is the caller?". Handlers trust req.user.

const extractBearerToken = (req: Request): string | null => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
};

export const verifyToken = (token: string): JwtPayload => {
  const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload & { is2FAPending?: boolean };
  // A 2FA-pending temp token must never act as an access token.
  if (decoded.is2FAPending || !decoded.sessionId) throw new Error('Not an access token');
  return decoded;
};

/** Resolve the session + active user for a token, or null. */
export const resolveCaller = async (token: string) => {
  const decoded = verifyToken(token);
  const session = await Session.findOne({ _id: decoded.sessionId, userId: decoded.id, isValid: true });
  if (!session) return { error: 'Session expired or revoked' as const };
  const user = await User.findById(decoded.id);
  if (!user) return { error: 'User not found' as const };
  if (user.status !== UserStatus.ACTIVE) return { error: 'Account is not active' as const };
  Session.updateOne({ _id: session._id }, { lastActive: new Date() }).catch(console.error);
  return { user, session };
};

export const isAuthenticated = async (req: Request, res: Response, next: NextFunction) => {
  const token = extractBearerToken(req);
  if (!token) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Authentication required' });
  try {
    const result = await resolveCaller(token);
    if ('error' in result) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: result.error });
    // Every service API is scoped to the reseller portal in X-Reseller.
    // Staff (admin pages) are exempt; customers and resellers must belong to it.
    if (req.tenant && !isStaff(result.user) && !canSignInAt(result.user, req.tenant)) {
      return res.status(403).json({
        success: false, code: 'WRONG_PORTAL', message: 'This account belongs to another provider’s portal',
        details: { resellerCode: await homeTenantCode(result.user) },
      });
    }
    req.user = result.user;
    req.userId = result.user._id.toString();
    req.sessionId = result.session._id.toString();
    next();
  } catch {
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Invalid or expired token' });
  }
};

/** Attach req.user when a valid token is present; continue anonymously otherwise. */
export const optionalAuthenticate = async (req: Request, _res: Response, next: NextFunction) => {
  const token = extractBearerToken(req);
  if (!token) return next();
  try {
    const result = await resolveCaller(token);
    const allowed = !("error" in result) && (!req.tenant || isStaff(result.user) || canSignInAt(result.user, req.tenant));
    if (allowed && !("error" in result)) {
      req.user = result.user;
      req.userId = result.user._id.toString();
      req.sessionId = result.session._id.toString();
    }
  } catch {
    // invalid token — continue anonymously
  }
  next();
};

/** Platform staff (super admin / admin). */
export const isAdmin = requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN);
/**
 * Movie operations: theatre owners (movies.operate) act on their own theatres;
 * platform staff with movies.catalog may act on all of them (ownership checks
 * in modules/movies/ownership.ts give staff the unrestricted view).
 */
export const isTheatreOwner: RequestHandler = (req, res, next) => {
  const user = req.user;
  if (!user) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Authentication required' });
  if (hasPermission(user, Permission.MOVIES_OPERATE) || (isStaff(user) && hasPermission(user, Permission.MOVIES_CATALOG))) return next();
  return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Only theatre operators and platform staff can manage theatres' });
};
