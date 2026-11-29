import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from './env.js';
import { allowedOrigins } from './config/cors.js';
import authRoutes from './modules/auth/auth.routes.js';
import passkeyRoutes from './modules/auth/passkey.routes.js';
import adminRoutes from './modules/movies/operations.routes.js';
import movieRoutes from './modules/movies/movie.routes.js';
import bookingRoutes from './modules/movies/booking.routes.js';
import searchRoutes from './modules/social/search.routes.js';
import reviewRoutes from './modules/social/review.routes.js';
import userRoutes from './modules/social/user.routes.js';
import theatreRoutes from './modules/movies/theatre.routes.js';
import issueRoutes from './modules/support/support.routes.js';
import paymentRoutes from './modules/movies/payment.routes.js';
import hashtagRoutes from './modules/social/hashtag.routes.js';
import postRoutes from './modules/social/post.routes.js';
import statsRoutes from './modules/movies/stats.routes.js';
import chatRoutes from './modules/chat/chat.routes.js';
import apiKeyRoutes from './modules/apiKeys/apiKeys.routes.js';
import apiKeyPublicRoutes from './modules/chat/chatApi.routes.js';
import externalWebhookRoutes from './modules/integrations/webhooks.routes.js';
import integrationRoutes from './modules/integrations/integrations.routes.js';
import urlPreviewRoutes from './modules/urlPreview/urlPreview.routes.js';
import apiServicePublicRoutes from './modules/codeShare/codeShare.routes.js';
import imageRoutes from './modules/image/image.routes.js';
import shareRoutes from "./modules/linkShare/linkShare.routes.js";
import chatbotRoutes, { chatSideRouter as chatbotChatRoutes } from './modules/chatbot/chatbot.routes.js';
import chatbotPreviewRoutes from './modules/chatbot/bot.preview.js';
import { getClientIp } from './utils/ip.util.js';
import { authRateLimiter, apiRateLimiter } from './middleware/rateLimit.middleware.js';
import errorMiddleware from './core/http/error.middleware.js';
import { ensureErrorCode } from './core/http/envelope.middleware.js';
import { attachTenant } from './modules/tenancy/tenancy.middleware.js';
import { tenantRouter } from './modules/tenancy/tenancy.routes.js';
import { themeRouter } from './modules/theme/theme.routes.js';
import { captchaApiRouter, oauthRouter, discoveryHandler } from './modules/authService/authService.routes.js';
import { optionalAuthenticate } from './middleware/auth.middleware.js';
import { accountRouter, manageRouter } from './modules/accounts/accounts.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { webhookEndpointsRouter } from './modules/webhooks/webhooks.routes.js';
import { requireService, type ServiceGateOptions } from './modules/catalog/catalog.middleware.js';
import { SERVICE_KEYS } from './modules/catalog/catalog.registry.js';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Enable trust proxy so that req.ip gets populated correctly when running behind reverse proxies
app.set('trust proxy', env.TRUST_PROXY_HOPS);

// Middleware
app.use(helmet());
// Origins are shared with the Socket.io server (config/cors.ts).
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  // Let the web app read which reseller portal the API resolved.
  exposedHeaders: ['X-Reseller-Resolved', 'Retry-After'],
}));
app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
// Every `success: false` body gets a `code` (see core/http/envelope.middleware).
app.use(ensureErrorCode);
app.use(express.static(path.join(__dirname, '../public')));

// The port opens before startup work finishes (a staging reset can take
// minutes, longer than the host's port scan). Until then every request except
// /health gets 503 + Retry-After, so nothing reads a half-wiped database.
// Tests mount `app` without server.ts, so it starts open there.
let ready = env.NODE_ENV === 'test';
export const markAppReady = () => { ready = true; };
app.use((req, res, next) => {
  if (ready || req.path === '/health') return next();
  res.set('Retry-After', '15').status(503).json({ success: false, code: 'STARTING', message: 'The server is starting up. Try again shortly.' });
});

// Webhook routes register BEFORE the global json parser so their per-route
// `express.raw` body capture (needed for HMAC over the exact bytes) isn't
// clobbered by a preceding `express.json` that already drained the stream.
app.use('/api/webhooks', externalWebhookRoutes);

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(express.urlencoded({ limit: '2mb', extended: true }));

// Health Check
app.get('/.well-known/openid-configuration', discoveryHandler);

app.get('/health', (req, res) => {
  res.status(200).json({ status: ready ? 'OK' : 'STARTING', ip: getClientIp(req) });
});

// Apply Global Rate Limiting to all /api endpoints (excluding external webhooks)
app.use('/api', apiRateLimiter);
// Resolve the reseller portal (X-Reseller header) for every API request.
app.use('/api', attachTenant);

// ── Route registration ──────────────────────────────────────────────────────
// Platform core (not services): identity, accounts, catalog, billing.
app.use('/api/auth', authRateLimiter, authRoutes);
app.use('/api/auth/passkey', authRateLimiter, passkeyRoutes);
app.use('/api/tenant', tenantRouter);
app.use('/api/theme', themeRouter);
// Authentication service for external platforms.
app.use('/api/v1/captcha', captchaApiRouter);
app.use('/api/oauth', oauthRouter);
app.use('/api/account', accountRouter);
app.use('/api/manage', manageRouter);
app.use('/api/services', catalogRouter);
app.use('/api/billing', billingRouter);
// Outgoing webhooks (inbound provider webhooks live on /api/webhooks/telinfy, mounted above).
app.use('/api/webhooks/endpoints', webhookEndpointsRouter);
app.use('/api/keys', apiKeyRoutes);
app.use('/api/stats', statsRoutes);

// Services. Each mount resolves the caller (if any) and enforces access to
// that service. `writesOnly` keeps public browsing open while gating actions;
// `allowAnonymous` leaves guest flows to the routes' own authorization.
const gate = (key: string, opts: ServiceGateOptions = {}) => [optionalAuthenticate, requireService(key, opts)];

app.use('/api/chat', gate(SERVICE_KEYS.CHAT, { allowAnonymous: true }), chatRoutes);
app.use('/api/public/chat', apiKeyPublicRoutes);
app.use('/api/chatbots', optionalAuthenticate, chatbotChatRoutes); // chat gate is per route inside
app.use('/api/chatbots', gate(SERVICE_KEYS.CHATBOT), chatbotRoutes);
app.use('/api/chatbot-preview', chatbotPreviewRoutes); // public, signed draft previews (no billing)
app.use('/api/issues', gate(SERVICE_KEYS.SUPPORT, { allowAnonymous: true }), issueRoutes);
app.use('/api/integrations', gate(SERVICE_KEYS.MESSAGING), integrationRoutes);
app.use('/api/url/preview', urlPreviewRoutes);
app.use('/api/public/api-service', apiServicePublicRoutes);
app.use('/api/images', imageRoutes);
app.use('/api/share', shareRoutes);

// Movie booking service.
const movies = gate(SERVICE_KEYS.MOVIES, { allowAnonymous: true, writesOnly: true });
app.use('/api/movies', movies, movieRoutes);
app.use('/api/theatres', movies, theatreRoutes);
app.use('/api/booking', movies, bookingRoutes);
app.use('/api/payment', gate(SERVICE_KEYS.MOVIES), paymentRoutes);
app.use('/api/movie-ops', gate(SERVICE_KEYS.MOVIES), adminRoutes);

// Social service.
const social = gate(SERVICE_KEYS.SOCIAL, { allowAnonymous: true, writesOnly: true });
app.use('/api/users', social, userRoutes);
app.use('/api/posts', social, postRoutes);
app.use('/api/hashtags', social, hashtagRoutes);
app.use('/api/reviews', social, reviewRoutes);
app.use('/api/search', searchRoutes);

// 404 handler
app.use((_req, res, _next) => {
  res.status(404).json({ success: false, message: 'API Route Not Found' });
});

// Global Error Handler
app.use(errorMiddleware);

export default app;
