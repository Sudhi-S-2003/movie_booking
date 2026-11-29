import type { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, parse, ok, actorOf } from '../../core/http/handler.js';
import * as OAuth from './oauth.service.js';

const clientSchema = z.object({
  name: z.string().trim().min(2).max(80),
  redirectUris: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
  logoUrl: z.string().trim().url().max(500).optional(),
});
const updateClientSchema = clientSchema.pick({ name: true, redirectUris: true }).partial();

const authorizeSchema = z.object({
  client_id: z.string().min(1).max(100),
  redirect_uri: z.string().min(1).max(500),
  response_type: z.string(),
  scope: z.string().max(200).optional(),
  state: z.string().max(500).optional(),
  code_challenge: z.string().max(200),
  code_challenge_method: z.string(),
  nonce: z.string().max(200).optional(),
});

// ── App owners ──────────────────────────────────────────────────────────────
export const listClients = asyncHandler(async (req, res) => { ok(res, await OAuth.listClients(actorOf(req)._id)); });
export const createClient = asyncHandler(async (req, res) => {
  ok(res, await OAuth.createClient(req, actorOf(req), parse(clientSchema, req.body)), 201);
});
export const updateClient = asyncHandler(async (req, res) => {
  ok(res, await OAuth.updateClient(req, actorOf(req)._id, String(req.params.id), parse(updateClientSchema, req.body)));
});
export const rotateSecret = asyncHandler(async (req, res) => {
  ok(res, await OAuth.rotateSecret(req, actorOf(req)._id, String(req.params.id)));
});
export const revokeClient = asyncHandler(async (req, res) => {
  await OAuth.revokeClient(req, actorOf(req)._id, String(req.params.id));
  ok(res, { revoked: true });
});

// ── Consent screen (signed-in user) ─────────────────────────────────────────
export const describe = asyncHandler(async (req, res) => {
  const d = await OAuth.describeAuthorization(parse(authorizeSchema, req.query));
  ok(res, { appName: d.appName, publisher: d.publisher, logoUrl: d.client.logoUrl ?? null, scopes: d.scopes, redirectHost: new URL(req.query.redirect_uri as string).host });
});
export const approve = asyncHandler(async (req, res) => {
  ok(res, await OAuth.approveAuthorization(req, actorOf(req), parse(authorizeSchema, req.body)));
});

// ── Protocol endpoints (RFC 6749 error format, no envelope) ─────────────────
const sendOAuthError = (res: Response, err: unknown) => {
  if (err instanceof OAuth.OAuthError) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(err.status).json({ error: err.error, error_description: err.description });
  }
  throw err;
};

/** Client credentials from HTTP Basic auth (client_secret_basic) or the body. */
const clientCredentials = (req: Request) => {
  const header = req.headers.authorization;
  if (header?.startsWith('Basic ')) {
    const [id = '', secret = ''] = Buffer.from(header.slice(6), 'base64').toString().split(':');
    return { client_id: decodeURIComponent(id), client_secret: decodeURIComponent(secret) };
  }
  return { client_id: String(req.body?.client_id ?? ''), client_secret: String(req.body?.client_secret ?? '') };
};

export const token = asyncHandler(async (req, res) => {
  try {
    const result = await OAuth.exchangeCode({
      grant_type: String(req.body?.grant_type ?? ''),
      code: String(req.body?.code ?? ''),
      redirect_uri: String(req.body?.redirect_uri ?? ''),
      code_verifier: String(req.body?.code_verifier ?? ''),
      ...clientCredentials(req),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendOAuthError(res, err);
  }
});

export const userinfo = asyncHandler(async (req, res) => {
  try {
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) throw new OAuth.OAuthError('invalid_token', 'Bearer access token required', 401);
    res.json(await OAuth.userInfo(header.slice(7).trim()));
  } catch (err) {
    sendOAuthError(res, err);
  }
});

export const discovery = (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json(OAuth.discoveryDocument());
};
