import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../../env.js';
import { AuthProvider, NotificationType, UserStatus } from '../../constants/enums.js';
import { registerSchema } from './auth.schemas.js';
import { canSignInAt, homeTenantCode } from '../tenancy/tenancy.service.js';
import type { AuthRequest, JwtPayload } from '../../interfaces/auth.interface.js';
import { disconnectSessionSockets } from '../../socket/index.js';
import { notificationService } from '../notifications/notification.service.js';
import { getClientIp } from '../../utils/ip.util.js';
import { generateCaptcha, createCaptchaToken, verifyCaptcha } from './captcha.js';
import * as AuthService from './auth.service.js';

const generateToken = (id: string, role: string, sessionId: string) =>
  jwt.sign(
    { id, role, sessionId } as JwtPayload,
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] } as SignOptions
  );

const generateTempToken = (id: string) =>
  jwt.sign(
    { id, is2FAPending: true },
    env.JWT_SECRET,
    { expiresIn: '5m' }
  );

export const register = async (req: Request, res: Response) => {
  try {
    // NOTE: `role` is deliberately NOT accepted — self-registration always
    // creates a plain user. Elevated roles are granted server-side only.
    const parsed = registerSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const fieldErrors = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]));
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid input', details: { fieldErrors } });
    }
    const { name, username, email, password, captchaText, captchaToken } = parsed.data;

    if (!(await verifyCaptcha(captchaText, captchaToken))) {
      return res.status(400).json({ success: false, message: 'Invalid or expired captcha. Please try again.' });
    }

    const existingEmail = await AuthService.checkExistingEmail(email);
    if (existingEmail) {
      return res.status(400).json({ success: false, message: 'Email already exists' });
    }

    const existingUsername = await AuthService.checkExistingUsername(username);
    if (existingUsername) {
      const suggestions = await AuthService.generateUsernameOpts(username);
      return res.status(400).json({
        success: false,
        message: 'Username already taken. Please try another.',
        suggestions,
      });
    }

    // The new account joins the reseller whose portal it signed up through.
    const user = await AuthService.createUser({ name, username, email, password, tenantId: req.tenant?.id });

    const { session, refreshToken } = await AuthService.createSession(
      user._id,
      req.headers['user-agent'] || 'unknown',
      getClientIp(req)
    );

    const token = generateToken(user._id.toString(), user.role, session._id.toString());

    res.status(201).json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        twoFactorEnabled: false,
      },
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { captchaText, captchaToken } = req.body;

    if (!(await verifyCaptcha(captchaText, captchaToken))) {
      return res.status(400).json({ success: false, message: 'Invalid or expired captcha. Please try again.' });
    }

    const raw = (req.body?.identifier ?? req.body?.email ?? req.body?.username ?? '')
      .toString()
      .trim();
    const password = req.body?.password;
    if (!raw || !password) {
      return res.status(400).json({ success: false, message: 'Credentials required' });
    }

    const user = await AuthService.findUserByCredentials(raw);
    if (!user || user.authProvider !== AuthProvider.LOCAL || !user.password) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const isMatch = await AuthService.verifyPassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
    if (user.status !== UserStatus.ACTIVE) {
      return res.status(403).json({ success: false, code: 'ACCOUNT_INACTIVE', message: 'This account is suspended or closed. Contact your provider.' });
    }
    // Accounts sign in only through their own reseller's portal. Reported
    // only after the password is verified, so it can't probe for accounts.
    if (req.tenant && !canSignInAt(user, req.tenant)) {
      const home = await homeTenantCode(user);
      return res.status(403).json({
        success: false, code: 'WRONG_PORTAL', message: 'Please sign in through your provider’s portal.', details: { resellerCode: home },
      });
    }

    if (user.twoFactorEnabled) {
      const tempToken = generateTempToken(user._id.toString());
      return res.status(200).json({
        success: true,
        requires2FA: true,
        tempToken,
      });
    }

    const { session, refreshToken } = await AuthService.createSession(
      user._id,
      req.headers['user-agent'] || 'unknown',
      getClientIp(req)
    );

    // Notify other sessions about the new login
    notificationService.notifyUser(user._id.toString(), 'New Login Detected', `A new device just logged into your account from ${session.userAgent} (${session.ip}).`, {
      severity: 'warning',
      ...session.toObject()
    }, NotificationType.SECURITY_ALERT);

    const token = generateToken(user._id.toString(), user.role, session._id.toString());

    res.status(200).json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        twoFactorEnabled: user.twoFactorEnabled,
      },
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const getCaptcha = async (_req: Request, res: Response) => {
  try {
    const { text, captchaImage } = await generateCaptcha();
    const captchaToken = await createCaptchaToken(text);

    res.status(200).json({
      success: true,
      captchaToken,
      captchaImage,
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const logout = async (req: AuthRequest, res: Response) => {
  try {
    if (req.sessionId) {
      const session = await AuthService.endSession(req.sessionId);
      if (session) {
        notificationService.notifyUser(req.user!._id.toString(), 'Session Terminated', `A session from ${session.userAgent} was recently logged out.`, {
          severity: 'info',
          ...session.toObject()
        }, NotificationType.SECURITY_ALERT);
      }
      disconnectSessionSockets(req.sessionId);
    }
    res.status(200).json({ success: true, message: 'Logged out successfully' });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const refresh = async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ success: false, message: 'Refresh token is required' });
    }

    const result = await AuthService.refreshSessionToken(refreshToken);
    if (!result) {
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
    }

    const { session, user, newRefreshToken } = result;
    const token = generateToken(user._id.toString(), user.role, session._id.toString());

    res.status(200).json({
      success: true,
      token,
      refreshToken: newRefreshToken,
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        twoFactorEnabled: user.twoFactorEnabled,
      }
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const setup2FA = async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const { secret, qrCodeDataUrl } = await AuthService.generate2FASecretForUser(user);

    res.status(200).json({
      success: true,
      qrCodeDataUrl,
      secret, // backup manual key
      message: '2FA setup initiated successfully'
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const verify2FA = async (req: AuthRequest, res: Response) => {
  try {
    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ success: false, message: 'Verification code is required' });
    }

    const { user, backupCodes } = await AuthService.verifyAndEnable2FA(req.user!._id, code);

    // Security notification
    notificationService.notifyUser(user._id.toString(), '2FA Enabled', 'Two-Factor Authentication has been successfully enabled on your account.', {
      severity: 'info',
    }, NotificationType.SECURITY_ALERT);

    res.status(200).json({
      success: true,
      backupCodes,
      message: 'Two-Factor Authentication enabled successfully'
    });
  } catch (error: any) {
    sendError(res, error, req);
  }
};

export const disable2FA = async (req: AuthRequest, res: Response) => {
  try {
    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ success: false, message: 'Verification code is required' });
    }

    const user = await AuthService.verifyAndDisable2FA(req.user!._id, code);

    // Security notification
    notificationService.notifyUser(user._id.toString(), '2FA Disabled', 'Two-Factor Authentication has been disabled on your account.', {
      severity: 'warning',
    }, NotificationType.SECURITY_ALERT);

    res.status(200).json({
      success: true,
      message: 'Two-Factor Authentication disabled successfully'
    });
  } catch (error: any) {
    sendError(res, error, req);
  }
};

export const complete2FALogin = async (req: Request, res: Response) => {
  try {
    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ success: false, message: 'Verification code is required' });
    }

    const user = req.user as any;
    if (!user || !user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: '2FA is not active for this request' });
    }

    const { usedBackupCode } = await AuthService.verify2FACodeForLogin(user, code);

    const { session, refreshToken } = await AuthService.createSession(
      user._id,
      req.headers['user-agent'] || 'unknown',
      getClientIp(req)
    );

    // Notify user
    notificationService.notifyUser(
      user._id.toString(),
      'New Login Verified',
      `A new device successfully logged in with 2FA ${usedBackupCode ? '(using backup code)' : ''} from ${session.userAgent} (${session.ip}).`,
      {
        severity: 'info',
        ...session.toObject()
      },
      NotificationType.SECURITY_ALERT
    );

    const token = generateToken(user._id.toString(), user.role, session._id.toString());

    res.status(200).json({
      success: true,
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        twoFactorEnabled: user.twoFactorEnabled,
      },
    });
  } catch (error: any) {
    sendError(res, error, req);
  }
};

export const listSessions = async (req: AuthRequest, res: Response) => {
  try {
    const sessions = await AuthService.getUserActiveSessions(req.user!._id, req.sessionId);
    res.status(200).json({ success: true, sessions });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const revokeSession = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    
    const session = await AuthService.revokeUserSession(id as string, String(req.user!._id));

    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }

    // Notify other sessions about the revocation
    notificationService.notifyUser(req.user!._id.toString(), 'Session Revoked', `A session from ${session.userAgent} was revoked by you.`, {
      severity: 'warning',
      ...session.toObject()
    }, NotificationType.SECURITY_ALERT);

    disconnectSessionSockets(session._id.toString());

    res.status(200).json({ success: true, message: 'Session revoked' });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const getMe = async (req: AuthRequest, res: Response) => {
  try {
    const user = await AuthService.getUserById(req.user!.id);
    res.status(200).json({ success: true, user });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
