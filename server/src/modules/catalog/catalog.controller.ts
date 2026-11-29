import mongoose from 'mongoose';
import { asyncHandler, parse, ok, actorOf } from '../../core/http/handler.js';
import { definedOnly } from '../../utils/object.util.js';
import { Errors } from '../../core/http/errors.js';
import { User } from '../../models/user.model.js';
import { canViewUser } from '../access/access.service.js';
import { audit } from '../audit/audit.service.js';
import { listServicesFor, setEnabled, setConfig, assignService, getCatalog, resolveAccess } from './entitlement.service.js';
import { updateService } from '../billing/pricingAdmin.service.js';
import { quotePrice } from '../billing/pricing.service.js';
import { toggleServiceSchema, serviceConfigSchema, assignServiceSchema, updateServiceSchema } from '../billing/billing.schemas.js';

/** GET /api/services — catalog with the caller's access state and price. */
export const listMyServices = asyncHandler(async (req, res) => {
  const actor = actorOf(req);
  const services = await listServicesFor(actor);
  const prices = await Promise.all(services.map((s) => quotePrice(actor, s.key).then((q) => q.unitPrice).catch(() => null)));
  ok(res, services.map((s, i) => ({ ...s, unitPrice: prices[i] })));
});

export const toggleMyService = asyncHandler(async (req, res) => {
  const { enabled } = parse(toggleServiceSchema, req.body);
  const key = String(req.params.key);
  const decision = await setEnabled(actorOf(req), key, enabled);
  await audit(req, { action: enabled ? 'service.enable' : 'service.disable', targetType: 'service', targetId: key });
  ok(res, decision);
});

export const configureMyService = asyncHandler(async (req, res) => {
  const { config } = parse(serviceConfigSchema, req.body);
  await setConfig(actorOf(req), String(req.params.key), config);
  ok(res, { saved: true });
});

/** GET /api/services/users/:id — a managed account's services (for managers). */
export const listUserServices = asyncHandler(async (req, res) => {
  const actor = actorOf(req);
  const id = String(req.params.id);
  if (!mongoose.isValidObjectId(id)) throw Errors.notFound('User');
  const target = await User.findById(id);
  if (!target || !canViewUser(actor, target)) throw Errors.notFound('User');
  ok(res, await listServicesFor(target));
});

export const assignUserService = asyncHandler(async (req, res) => {
  const actor = actorOf(req);
  const { allowed } = parse(assignServiceSchema, req.body);
  const id = String(req.params.id);
  if (!mongoose.isValidObjectId(id)) throw Errors.notFound('User');
  const target = await User.findById(id);
  if (!target) throw Errors.notFound('User');
  const key = String(req.params.key);
  await assignService(actor, target, key, allowed);
  await audit(req, { action: allowed ? 'service.assign' : 'service.revoke', targetType: 'user', targetId: id, targetAncestors: target.ancestors, changes: { service: key } });
  ok(res, { serviceKey: key, allowed });
});

/** Staff catalog management. */
export const listCatalog = asyncHandler(async (_req, res) => { ok(res, [...(await getCatalog()).values()]); });
export const patchService = asyncHandler(async (req, res) => {
  ok(res, await updateService(req, actorOf(req), String(req.params.key), definedOnly(parse(updateServiceSchema, req.body))));
});

/**
 * GET /api/services/public — public price list for the portal in X-Reseller.
 * Shows only services that reseller offers, at the price its customers pay
 * (base + any platform markup for the reseller + the reseller's markup).
 */
export const publicCatalog = asyncHandler(async (req, res) => {
  const tenantId = req.tenant?.id;
  const reseller = tenantId ? await User.findById(tenantId) : null;
  const catalog = [...(await getCatalog()).values()].filter((s) => s.status !== 'disabled');
  // A representative customer of this reseller, used only to quote prices.
  const sampleCustomer = reseller && {
    _id: new mongoose.Types.ObjectId(), role: 'user' as const, status: 'active' as const, permissions: [], isProtected: false,
    parentId: reseller._id, ancestors: [...(reseller.ancestors ?? []), reseller._id],
  };
  const rows = await Promise.all(catalog.map(async (s) => {
    const offered = !reseller || reseller.role === 'super_admin' ? s.selfServe : (await resolveAccess(reseller, s.key)).allowed;
    if (!offered) return null;
    const priceFor = async (tier?: string) =>
      sampleCustomer ? (await quotePrice(sampleCustomer as never, s.key, tier)).unitPrice : (tier ? s.priceTiers.find((t) => t.key === tier)?.basePrice ?? s.basePrice : s.basePrice);
    const unitPrice = await priceFor();
    // Services priced per tier (chat: 1:1, guest link, group sizes) list each tier's price for this portal.
    const tiers = s.priceTiers?.length
      ? await Promise.all(s.priceTiers.map(async (t) => ({ key: t.key, label: t.label, unitPrice: await priceFor(t.key) })))
      : undefined;
    return {
      key: s.key, name: s.name, description: s.description, category: s.category, status: s.status, unitLabel: s.unitLabel, unitPrice,
      ...(tiers ? { tiers, fromPrice: Math.min(...tiers.map((t) => t.unitPrice)) } : {}),
    };
  }));
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.setHeader('Vary', 'X-Reseller');
  ok(res, rows.filter(Boolean));
});
