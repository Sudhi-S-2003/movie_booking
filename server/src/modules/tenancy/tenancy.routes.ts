import { Router } from 'express';
import { ok } from '../../core/http/handler.js';

/** /api/tenant — the reseller portal resolved from X-Reseller (public, for branding). */
export const tenantRouter = Router();
tenantRouter.get('/', (req, res) => {
  ok(res, req.tenant ? { code: req.tenant.code, name: req.tenant.name, isDefault: req.tenant.isDefault } : null);
});
