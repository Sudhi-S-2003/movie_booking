import { Router, type RequestHandler } from 'express';
import { isAuthenticatedApiKey } from '../apiKeys/apiKey.middleware.js';
import { requireService } from '../catalog/catalog.middleware.js';
import { SERVICE_KEYS } from '../catalog/catalog.registry.js';
import { ApiServiceCategory } from '../../constants/enums.js';
import { rateLimiter } from '../../middleware/rateLimit.middleware.js';
import * as Captcha from './captcha.controller.js';
import * as OAuthC from './oauth.controller.js';
import { isAuthenticated } from '../../middleware/auth.middleware.js';

/** API keys for these endpoints must be created with category "auth". */
const requireAuthKey: RequestHandler = (req, res, next) =>
  req.apiKeyCategory === ApiServiceCategory.AUTH
    ? next()
    : res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Use an API key with category "auth"' });

/** Per-key limit so one integration can't flood challenge generation. */
const perKeyLimit = rateLimiter({
  windowMs: 60_000, max: 120, scope: 'captcha', keyFn: (req) => req.apiKeyId ?? 'anon',
  message: 'Captcha rate limit reached for this API key',
});

/** /api/v1/captcha — standalone captcha for external sites. */
export const captchaApiRouter = Router();
captchaApiRouter.use(isAuthenticatedApiKey, requireAuthKey, requireService(SERVICE_KEYS.AUTH), perKeyLimit);
captchaApiRouter.post('/', Captcha.createChallenge);
captchaApiRouter.post('/verify', Captcha.verifyChallenge);


/** /api/oauth — Sign in with the platform (OAuth 2.0 + OpenID Connect). */
export const oauthRouter = Router();
// Protocol endpoints called by integrators' servers (no platform session).
oauthRouter.post('/token', OAuthC.token);
oauthRouter.get('/userinfo', OAuthC.userinfo);
// Consent screen (the signed-in user approving an app).
oauthRouter.get('/authorize', isAuthenticated, OAuthC.describe);
oauthRouter.post('/authorize', isAuthenticated, OAuthC.approve);
// App owners manage their registered apps (Authentication service required).
const appOwner = [isAuthenticated, requireService(SERVICE_KEYS.AUTH)];
oauthRouter.get('/clients', appOwner, OAuthC.listClients);
oauthRouter.post('/clients', appOwner, OAuthC.createClient);
oauthRouter.patch('/clients/:id', appOwner, OAuthC.updateClient);
oauthRouter.post('/clients/:id/rotate-secret', appOwner, OAuthC.rotateSecret);
oauthRouter.delete('/clients/:id', appOwner, OAuthC.revokeClient);

export const discoveryHandler = OAuthC.discovery;
