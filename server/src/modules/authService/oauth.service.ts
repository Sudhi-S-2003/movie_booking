import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import type { Request } from 'express';
import { env } from '../../env.js';
import { User } from '../../models/user.model.js';
import { UserStatus } from '../../constants/enums.js';
import type { IUser } from '../../interfaces/models.interface.js';
import { Errors } from '../../core/http/errors.js';
import { safeEqual } from '../../utils/signature.util.js';
import { audit } from '../audit/audit.service.js';
import { chargeUsage } from '../billing/charge.service.js';
import { assertServiceAccess } from '../catalog/entitlement.service.js';
import { SERVICE_KEYS } from '../catalog/catalog.registry.js';
import { OAuthClient, OAuthCode, OAuthToken, OAUTH_SCOPES, type OAuthScope } from './oauth.models.js';

/**
 * OAuth 2.0 authorization-code flow with PKCE (S256, required) and OpenID
 * Connect ID tokens — "Sign in with <platform>".
 *
 * ID tokens are HS256-signed with the client's secret (allowed by OIDC for
 * confidential clients), so integrators verify them with the secret they
 * already hold; no key distribution needed.
 */

type Ctx = Pick<Request, 'user' | 'ip' | 'socket' | 'headers'>;

const CODE_TTL_MS = 60_000;
const TOKEN_TTL_S = 3600;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const base64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const ISSUER = env.API_URL;

// ─── Client management (app owners) ─────────────────────────────────────────

/** Redirect URIs must be https (http only for localhost), with no fragment. */
export const validateRedirectUri = (raw: string): string => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw Errors.badRequest(`Invalid redirect URL: ${raw}`);
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) throw Errors.badRequest('Redirect URLs must use https (http is allowed for localhost only)');
  if (url.hash) throw Errors.badRequest('Redirect URLs cannot contain a #fragment');
  return url.toString();
};

const toClientDto = (c: { _id: unknown; name: string; clientId: string; redirectUris: string[]; logoUrl?: string; revokedAt?: Date; createdAt: Date }) => ({
  id: String(c._id), name: c.name, clientId: c.clientId, redirectUris: c.redirectUris,
  logoUrl: c.logoUrl ?? null, revoked: !!c.revokedAt, createdAt: c.createdAt,
});

const newSecret = () => `cs_${base64url(randomBytes(32))}`;

export const listClients = async (ownerId: mongoose.Types.ObjectId) =>
  (await OAuthClient.find({ ownerId }).sort({ createdAt: -1 }).lean()).map(toClientDto);

export const createClient = async (ctx: Ctx, owner: Pick<IUser, '_id' | 'role' | 'status' | 'parentId' | 'ancestors' | 'permissions' | 'isProtected'>, input: { name: string; redirectUris: string[]; logoUrl?: string | undefined }) => {
  await assertServiceAccess(owner, SERVICE_KEYS.AUTH);
  const redirectUris = [...new Set(input.redirectUris.map(validateRedirectUri))];
  const secret = newSecret();
  const client = await OAuthClient.create({
    ownerId: owner._id, name: input.name, clientId: `cl_${base64url(randomBytes(12))}`,
    clientSecretHash: await bcrypt.hash(secret, 10), redirectUris,
    ...(input.logoUrl ? { logoUrl: input.logoUrl } : {}),
  });
  await audit(ctx, { action: 'oauth.client_create', targetType: 'oauth_client', targetId: client.clientId });
  return { client: toClientDto(client), clientSecret: secret };
};

const ownedClient = async (ownerId: mongoose.Types.ObjectId, id: string) => {
  if (!mongoose.isValidObjectId(id)) throw Errors.notFound('App');
  const client = await OAuthClient.findOne({ _id: id, ownerId });
  if (!client) throw Errors.notFound('App');
  return client;
};

export const updateClient = async (ctx: Ctx, ownerId: mongoose.Types.ObjectId, id: string, input: { name?: string | undefined; redirectUris?: string[] | undefined }) => {
  const client = await ownedClient(ownerId, id);
  if (input.name) client.name = input.name;
  if (input.redirectUris) client.redirectUris = [...new Set(input.redirectUris.map(validateRedirectUri))];
  await client.save();
  await audit(ctx, { action: 'oauth.client_update', targetType: 'oauth_client', targetId: client.clientId });
  return toClientDto(client);
};

export const rotateSecret = async (ctx: Ctx, ownerId: mongoose.Types.ObjectId, id: string) => {
  const client = await ownedClient(ownerId, id);
  const secret = newSecret();
  await OAuthClient.updateOne({ _id: client._id }, { $set: { clientSecretHash: await bcrypt.hash(secret, 10) } });
  await audit(ctx, { action: 'oauth.client_rotate_secret', targetType: 'oauth_client', targetId: client.clientId });
  return { clientSecret: secret };
};

export const revokeClient = async (ctx: Ctx, ownerId: mongoose.Types.ObjectId, id: string) => {
  const client = await ownedClient(ownerId, id);
  client.revokedAt = new Date();
  await client.save();
  await OAuthToken.updateMany({ clientId: client.clientId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
  await audit(ctx, { action: 'oauth.client_revoke', targetType: 'oauth_client', targetId: client.clientId });
};

// ─── Authorization (consent) ────────────────────────────────────────────────

export interface AuthorizeParams {
  client_id: string;
  redirect_uri: string;
  response_type: string;
  scope?: string | undefined;
  state?: string | undefined;
  code_challenge: string;
  code_challenge_method: string;
  nonce?: string | undefined;
}

const parseScopes = (scope: string | undefined): OAuthScope[] => {
  const requested = (scope ?? 'openid').split(/\s+/).filter(Boolean);
  const unknown = requested.filter((s) => !(OAUTH_SCOPES as readonly string[]).includes(s));
  if (unknown.length) throw Errors.badRequest(`Unsupported scope: ${unknown.join(' ')}`);
  if (!requested.includes('openid')) requested.unshift('openid');
  return [...new Set(requested)] as OAuthScope[];
};

/** Validate an authorization request; returns what the consent screen shows. */
export const describeAuthorization = async (params: AuthorizeParams) => {
  if (params.response_type !== 'code') throw Errors.badRequest('response_type must be "code"');
  if (params.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge ?? '')) {
    throw Errors.badRequest('PKCE is required: code_challenge with code_challenge_method=S256');
  }
  const client = await OAuthClient.findOne({ clientId: params.client_id, revokedAt: { $exists: false } }).lean();
  if (!client) throw Errors.badRequest('Unknown or revoked client_id');
  // Exact match only — prevents open redirects and code theft.
  if (!client.redirectUris.includes(params.redirect_uri)) throw Errors.badRequest('redirect_uri is not registered for this app');
  const owner = await User.findById(client.ownerId).select('name brandName status');
  if (!owner || owner.status !== UserStatus.ACTIVE) throw Errors.badRequest('This app is not available');
  return { client, scopes: parseScopes(params.scope), appName: client.name, publisher: owner.brandName || owner.name };
};

/** The signed-in user approved: issue a single-use code and the redirect URL. */
export const approveAuthorization = async (ctx: Ctx, user: Pick<IUser, '_id' | 'status'>, params: AuthorizeParams) => {
  const { client, scopes } = await describeAuthorization(params);
  if (user.status !== UserStatus.ACTIVE) throw Errors.forbidden('Your account is not active');
  const code = base64url(randomBytes(32));
  await OAuthCode.create({
    codeHash: sha256(code), clientId: client.clientId, userId: user._id, redirectUri: params.redirect_uri,
    scopes, codeChallenge: params.code_challenge, expiresAt: new Date(Date.now() + CODE_TTL_MS),
    ...(params.nonce ? { nonce: params.nonce.slice(0, 200) } : {}),
  });
  await audit(ctx, { action: 'oauth.authorize', targetType: 'oauth_client', targetId: client.clientId, changes: { scopes } });
  const redirect = new URL(params.redirect_uri);
  redirect.searchParams.set('code', code);
  if (params.state) redirect.searchParams.set('state', params.state);
  return { redirectTo: redirect.toString() };
};

// ─── Token endpoint ─────────────────────────────────────────────────────────

/** RFC 6749 error shape for the token endpoint. */
export class OAuthError extends Error {
  constructor(readonly error: string, readonly description: string, readonly status = 400) { super(description); }
}

export interface TokenRequest {
  grant_type: string;
  code: string;
  redirect_uri: string;
  client_id: string;
  client_secret: string;
  code_verifier: string;
}

export const exchangeCode = async (req: TokenRequest) => {
  if (req.grant_type !== 'authorization_code') throw new OAuthError('unsupported_grant_type', 'Only authorization_code is supported');
  const client = await OAuthClient.findOne({ clientId: req.client_id, revokedAt: { $exists: false } }).select('+clientSecretHash');
  if (!client || !req.client_secret || !(await bcrypt.compare(req.client_secret, client.clientSecretHash))) {
    throw new OAuthError('invalid_client', 'Client authentication failed', 401);
  }
  // Single use: the code is deleted as it is read.
  const stored = await OAuthCode.findOneAndDelete({ codeHash: sha256(req.code ?? ''), expiresAt: { $gt: new Date() } });
  if (!stored || stored.clientId !== client.clientId || stored.redirectUri !== req.redirect_uri) {
    throw new OAuthError('invalid_grant', 'Code is invalid, expired, already used, or was issued to another app');
  }
  const challenge = base64url(createHash('sha256').update(req.code_verifier ?? '').digest());
  if (!safeEqual(challenge, stored.codeChallenge)) throw new OAuthError('invalid_grant', 'PKCE code_verifier does not match');

  const user = await User.findById(stored.userId);
  if (!user || user.status !== UserStatus.ACTIVE) throw new OAuthError('invalid_grant', 'User is no longer active');

  // Bill the app owner one sign-in.
  const owner = await User.findById(client.ownerId);
  if (!owner) throw new OAuthError('invalid_client', 'App owner not found', 401);
  try {
    await chargeUsage({ user: owner, serviceKey: SERVICE_KEYS.AUTH, units: 1, idempotencyKey: `oauth:code:${stored.codeHash}`, description: `Sign-in via ${client.name}`, source: { channel: 'api', label: client.name } });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 402 || status === 403) throw new OAuthError('temporarily_unavailable', 'The app owner’s account cannot be billed for sign-ins right now', 503);
    throw err;
  }

  const accessToken = `at_${base64url(randomBytes(32))}`;
  await OAuthToken.create({
    tokenHash: sha256(accessToken), clientId: client.clientId, userId: user._id, scopes: stored.scopes,
    expiresAt: new Date(Date.now() + TOKEN_TTL_S * 1000),
  });
  const now = Math.floor(Date.now() / 1000);
  const idToken = jwt.sign(
    {
      iss: ISSUER, sub: String(user._id), aud: client.clientId, iat: now, exp: now + TOKEN_TTL_S,
      ...(stored.nonce ? { nonce: stored.nonce } : {}),
      ...claimsFor(user, stored.scopes),
    },
    req.client_secret,
    { algorithm: 'HS256' },
  );
  return { access_token: accessToken, token_type: 'Bearer', expires_in: TOKEN_TTL_S, id_token: idToken, scope: stored.scopes.join(' ') };
};

/** Standard OIDC claims released per scope. */
const claimsFor = (user: Pick<IUser, '_id' | 'name' | 'username' | 'email' | 'avatar'>, scopes: OAuthScope[]) => ({
  ...(scopes.includes('profile') ? { name: user.name, preferred_username: user.username, ...(user.avatar ? { picture: user.avatar } : {}) } : {}),
  ...(scopes.includes('email') ? { email: user.email, email_verified: false } : {}),
});

export const userInfo = async (bearer: string) => {
  const token = await OAuthToken.findOne({ tokenHash: sha256(bearer), expiresAt: { $gt: new Date() }, revokedAt: { $exists: false } }).lean();
  if (!token) throw new OAuthError('invalid_token', 'Access token is invalid or expired', 401);
  const user = await User.findById(token.userId);
  if (!user || user.status !== UserStatus.ACTIVE) throw new OAuthError('invalid_token', 'User is no longer active', 401);
  return { sub: String(user._id), ...claimsFor(user, token.scopes) };
};

export const discoveryDocument = () => ({
  issuer: ISSUER,
  authorization_endpoint: `${env.FRONTEND_URL}/oauth/authorize`,
  token_endpoint: `${ISSUER}/api/oauth/token`,
  userinfo_endpoint: `${ISSUER}/api/oauth/userinfo`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['HS256'],
  scopes_supported: [...OAUTH_SCOPES],
  token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
  code_challenge_methods_supported: ['S256'],
  claims_supported: ['sub', 'name', 'preferred_username', 'picture', 'email', 'email_verified'],
});
