import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncHandler, actorOf, ok, parse } from '../../core/http/handler.js';
import { isAuthenticated } from '../../middleware/auth.middleware.js';
import { audit } from '../audit/audit.service.js';
import { themeSchema, THEME_FONTS, DEFAULT_THEME } from './theme.schema.js';
import * as themes from './theme.service.js';

/**
 * /api/theme
 *   GET  /                 published theme of the portal in X-Reseller (public)
 *   GET  /editor           draft + published theme the caller may edit
 *   PUT  /editor/draft     save draft            (body: { theme, version? })
 *   POST /editor/publish   make the draft live
 *   POST /editor/reset     draft <- platform default
 *   POST /editor/discard   draft <- published
 * Editor routes accept `?resellerId=` (staff only; resellers edit only their own).
 */
export const themeRouter = Router();

themeRouter.get('/', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  ok(res, await themes.getPublishedTheme(req.tenant?.id));
}));

const ownerFor = (req: Request) =>
  themes.resolveThemeOwner(actorOf(req), typeof req.query.resellerId === 'string' ? req.query.resellerId : undefined);

themeRouter.get('/editor', isAuthenticated, asyncHandler(async (req, res) => {
  const ownerId = await ownerFor(req);
  ok(res, { ownerId, ...(await themes.getEditorTheme(ownerId)), defaults: DEFAULT_THEME, fonts: THEME_FONTS });
}));

const draftBody = z.object({ theme: themeSchema, version: z.number().int().min(0).optional() });

themeRouter.put('/editor/draft', isAuthenticated, asyncHandler(async (req, res) => {
  const ownerId = await ownerFor(req);
  const { theme, version } = parse(draftBody, req.body);
  ok(res, await themes.saveDraft(ownerId, actorOf(req)._id, theme, version));
}));

const ACTIONS = { publish: themes.publishDraft, reset: themes.resetDraft, discard: themes.discardDraft } as const;

for (const [name, fn] of Object.entries(ACTIONS)) {
  themeRouter.post(`/editor/${name}`, isAuthenticated, asyncHandler(async (req, res) => {
    const ownerId = await ownerFor(req);
    const result = await fn(ownerId, actorOf(req)._id);
    await audit(req, { action: `theme.${name}`, targetType: 'theme', targetId: ownerId });
    ok(res, result);
  }));
}
