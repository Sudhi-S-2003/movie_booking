/**
 * End-to-end tests for the platform core: auth hardening, protected super
 * admin, role/subtree scoping, service entitlements, pricing hierarchy,
 * prepaid/postpaid billing, wallet transfers and signed-link scopes.
 *
 * Runs against a real MongoDB replica set (see `npm run test` / README).
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, api, captcha, login, portalOf, SUPER_ADMIN, type Harness } from './helpers.js';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';

let h: Harness;
let rootToken: string;
const M = 1_000_000; // micros per rupee

before(async () => {
  process.env.DISABLE_RATE_LIMIT = '1';
  h = await setup();
  rootToken = await login(h.baseUrl, SUPER_ADMIN.email, SUPER_ADMIN.password);
});
after(async () => { await h.close(); });

const register = async (username: string, extra: Record<string, unknown> = {}) =>
  api(h.baseUrl, 'POST', '/auth/register', {
    body: { name: username, username, email: `${username}@test.local`, password: 'Passw0rd!x', ...(await captcha()), ...extra },
  });

const createAs = async (token: string, username: string, role: 'user' | 'reseller' = 'user', extra: Record<string, unknown> = {}) => {
  const res = await api(h.baseUrl, 'POST', '/manage/users', {
    token, body: { name: username, username, email: `${username}@test.local`, password: 'Passw0rd!x', role, ...extra },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { id: res.body.data.id as string, token: await login(h.baseUrl, username, 'Passw0rd!x') };
};

describe('authentication', () => {
  test('self-registration ignores a supplied role', async () => {
    const res = await register('mallory', { role: 'admin' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'user');
  });

  test('captcha challenges are single-use', async () => {
    const c = await captcha('WXYZ');
    const first = await api(h.baseUrl, 'POST', '/auth/login', { body: { identifier: 'mallory', password: 'wrong-pass-1', ...c } });
    assert.equal(first.status, 401); // captcha accepted, password wrong
    const replay = await api(h.baseUrl, 'POST', '/auth/login', { body: { identifier: 'mallory', password: 'Passw0rd!x', ...c } });
    assert.equal(replay.status, 400); // same challenge rejected
  });

  test('weak passwords are rejected', async () => {
    const res = await register('weakling', { password: 'short' });
    assert.equal(res.status, 400);
  });
});

describe('protected super admin', () => {
  test('cannot be modified through the management API', async () => {
    const admin = await createAs(rootToken, 'staffer');
    const promote = await api(h.baseUrl, 'POST', `/manage/users/${admin.id}/role`, { token: rootToken, body: { role: 'admin' } });
    assert.equal(promote.status, 200);
    const adminToken = await login(h.baseUrl, 'staffer', 'Passw0rd!x');

    const me = await api(h.baseUrl, 'GET', '/account/me', { token: rootToken });
    const rootId = me.body.data.id;
    for (const [method, path, body] of [
      ['POST', `/manage/users/${rootId}/suspend`, { reason: 'takeover attempt' }],
      ['POST', `/manage/users/${rootId}/role`, { role: 'user' }],
      ['PATCH', `/manage/users/${rootId}`, { name: 'pwned' }],
      ['POST', `/manage/users/${rootId}/close`, { reason: 'takeover attempt' }],
    ] as const) {
      const res = await api(h.baseUrl, method, path, { token: adminToken, body });
      assert.equal(res.status, 403, `${method} ${path} should be refused`);
    }
  });

  test('data layer refuses protected writes outside the system context', async () => {
    const { User } = await import('../src/models/user.model.js');
    const root = await User.findOne({ email: SUPER_ADMIN.email });
    root!.role = 'user';
    await assert.rejects(root!.save(), /protected/i);
    const res = await User.updateOne({ _id: root!._id }, { $set: { status: 'suspended' } });
    assert.equal(res.modifiedCount, 0);
    const del = await User.deleteOne({ _id: root!._id });
    assert.equal(del.deletedCount, 0);
    await assert.rejects(User.create({ name: 'x', username: 'fakeroot', email: 'f@t.l', password: 'x', role: 'super_admin' }), /bootstrap/i);
  });

  test('wallet is unlimited and cannot be unset or granted via API', async () => {
    const summary = await api(h.baseUrl, 'GET', '/billing/summary', { token: rootToken });
    assert.equal(summary.body.data.account.isUnlimited, true);
    const { BillingAccount } = await import('../src/modules/billing/billing.models.js');
    await assert.rejects(BillingAccount.updateMany({}, { $set: { isUnlimited: true } }), /system/i);
  });
});

describe('reseller hierarchy and entitlements', () => {
  test('resellers manage only their own subtree; admins cannot manage staff', async () => {
    const r1 = await createAs(rootToken, 'reseller_one', 'reseller');
    const r2 = await createAs(rootToken, 'reseller_two', 'reseller');
    const c1 = await createAs(r1.token, 'cust_of_one');

    const peek = await api(h.baseUrl, 'GET', `/manage/users/${c1.id}`, { token: r2.token });
    assert.equal(peek.status, 404);
    const list = await api(h.baseUrl, 'GET', '/manage/users', { token: r1.token });
    assert.deepEqual(list.body.data.items.map((u: { username: string }) => u.username), ['cust_of_one']);

    const staffToken = await login(h.baseUrl, 'staffer', 'Passw0rd!x');
    const me = await api(h.baseUrl, 'GET', '/account/me', { token: staffToken });
    const other = await createAs(rootToken, 'staffer_two');
    await api(h.baseUrl, 'POST', `/manage/users/${other.id}/role`, { token: rootToken, body: { role: 'admin' } });
    const res = await api(h.baseUrl, 'POST', `/manage/users/${other.id}/suspend`, { token: staffToken, body: { reason: 'peer suspend' } });
    assert.equal(res.status, 404);
    assert.ok(me.body.data.id);
  });

  test('revoking a service from a reseller cuts off its customers', async () => {
    const r1Token = await login(h.baseUrl, 'reseller_one', 'Passw0rd!x');
    const list = await api(h.baseUrl, 'GET', '/manage/users?q=reseller_one', { token: rootToken });
    const r1Id = list.body.data.items[0].id;

    // Reseller is platform-direct, so self-serve chat is implied; staff revokes it.
    const revoke = await api(h.baseUrl, 'PUT', `/services/users/${r1Id}/chat`, { token: rootToken, body: { allowed: false } });
    assert.equal(revoke.status, 200);

    const custToken = await login(h.baseUrl, 'cust_of_one', 'Passw0rd!x');
    const services = await api(h.baseUrl, 'GET', '/services', { token: custToken });
    const chat = services.body.data.find((s: { key: string }) => s.key === 'chat');
    assert.equal(chat.usable, false);
    const blocked = await api(h.baseUrl, 'GET', '/chat/conversations', { token: custToken });
    assert.equal(blocked.status, 403);

    await api(h.baseUrl, 'PUT', `/services/users/${r1Id}/chat`, { token: rootToken, body: { allowed: true } });
    const ok = await api(h.baseUrl, 'GET', '/chat/conversations', { token: custToken });
    assert.equal(ok.status, 200);
    assert.ok(r1Token);
  });
});

describe('pricing and billing', () => {
  const setup = async () => {
    const { Service } = await import('../src/modules/catalog/catalog.models.js');
    const { invalidateCatalogCache } = await import('../src/modules/catalog/entitlement.service.js');
    await Service.updateOne({ key: 'url-preview' }, { $set: { basePrice: 1000 } }); // ₹0.001/unit
    invalidateCatalogCache();
    const r = await createAs(rootToken, 'price_reseller', 'reseller');
    const c = await createAs(r.token, 'price_customer');
    // Staff: reseller pays base + 10%. Reseller: customer pays reseller price + 50 micros.
    assert.equal((await api(h.baseUrl, 'PUT', `/billing/pricing/resellers/${r.id}`, { token: rootToken, body: { serviceKey: 'url-preview', type: 'percent', value: 1000 } })).status, 200);
    assert.equal((await api(h.baseUrl, 'PUT', '/billing/pricing/customers', { token: r.token, body: { serviceKey: '*', type: 'fixed', value: 50, customerId: null } })).status, 200);
    return { r, c };
  };

  test('price hierarchy, prepaid debit, reseller earnings, idempotency, insufficient funds', async () => {
    const { r, c } = await setup();
    const quote = await api(h.baseUrl, 'GET', '/billing/quote?serviceKey=url-preview&units=10', { token: c.token });
    assert.equal(quote.body.data.unitPrice, 1150); // 1000 + 10% + 50

    const { chargeUsage } = await import('../src/modules/billing/charge.service.js');
    const { User } = await import('../src/models/user.model.js');
    const customer = (await User.findById(c.id))!;

    await assert.rejects(chargeUsage({ user: customer, serviceKey: 'url-preview', units: 10, description: 't' }), /Insufficient/);

    // Reseller funds its customer (reseller itself funded by the platform).
    assert.equal((await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: r.id, amount: 5 * M, reference: 'BANK-1' } })).status, 201);
    assert.equal((await api(h.baseUrl, 'POST', '/billing/transfers', { token: r.token, body: { toUserId: c.id, amount: 1 * M } })).status, 201);

    const first = await chargeUsage({ user: customer, serviceKey: 'url-preview', units: 10, idempotencyKey: 'test:charge:1', description: 't' });
    const again = await chargeUsage({ user: customer, serviceKey: 'url-preview', units: 10, idempotencyKey: 'test:charge:1', description: 't' });
    assert.equal(first.usage.total, 11_500);
    assert.equal(first.usage.platformAmount, 11_000);
    assert.equal(again.duplicate, true);

    const cust = await api(h.baseUrl, 'GET', '/billing/summary', { token: c.token });
    assert.equal(cust.body.data.account.balance, 1 * M - 11_500);
    const resl = await api(h.baseUrl, 'GET', '/billing/summary', { token: r.token });
    assert.equal(resl.body.data.account.balance, 4 * M + 500); // 5M - 1M transfer + 50×10 markup
    assert.equal(resl.body.data.account.lifetimeEarnings, 500);
  });

  test('postpaid: credit limit, invoice, wallet payment settles reseller earnings', async () => {
    const { User } = await import('../src/models/user.model.js');
    const { chargeUsage } = await import('../src/modules/billing/charge.service.js');
    const r = await api(h.baseUrl, 'GET', '/manage/users?q=price_reseller', { token: rootToken });
    const rToken = await login(h.baseUrl, 'price_reseller', 'Passw0rd!x');
    const pc = await createAs(rToken, 'postpaid_customer');
    const cfg = await api(h.baseUrl, 'PATCH', `/billing/users/${pc.id}/config`, { token: rToken, body: { mode: 'postpaid', creditLimit: 20_000 } });
    assert.equal(cfg.status, 200, JSON.stringify(cfg.body));

    const customer = (await User.findById(pc.id))!;
    await chargeUsage({ user: customer, serviceKey: 'url-preview', units: 10, description: 'p1' }); // 11,500
    await assert.rejects(chargeUsage({ user: customer, serviceKey: 'url-preview', units: 10, description: 'p2' }), /credit limit/);

    const before = await api(h.baseUrl, 'GET', '/billing/summary', { token: rToken });
    assert.equal(before.body.data.account.pendingEarnings, 500);

    const close = await api(h.baseUrl, 'POST', `/billing/users/${pc.id}/close-cycle`, { token: rToken });
    assert.equal(close.status, 200);
    assert.equal(close.body.data.total, 11_500);

    // Customer pays from its wallet (funded by the reseller).
    await api(h.baseUrl, 'POST', '/billing/transfers', { token: rToken, body: { toUserId: pc.id, amount: 20_000 } });
    const pay = await api(h.baseUrl, 'POST', `/billing/invoices/${close.body.data._id}/pay`, { token: pc.token, body: { method: 'wallet' } });
    assert.equal(pay.status, 200, JSON.stringify(pay.body));

    const after = await api(h.baseUrl, 'GET', '/billing/summary', { token: rToken });
    assert.equal(after.body.data.account.pendingEarnings, 0);
    assert.equal(after.body.data.account.lifetimeEarnings, 1000);
    const custAfter = await api(h.baseUrl, 'GET', '/billing/summary', { token: pc.token });
    assert.equal(custAfter.body.data.account.outstanding, 0);
    assert.equal(custAfter.body.data.account.balance, 20_000 - 11_500);
    assert.ok(r.body.data.items.length);
  });

  test('postpaid life cycle: bill rises, invoice resets it, overdue freezes, auto-pay unfreezes', async () => {
    const { User } = await import('../src/models/user.model.js');
    const { chargeUsage } = await import('../src/modules/billing/charge.service.js');
    const { runBillingJobs } = await import('../src/modules/billing/billingJobs.js');
    const { unfreezeIfSettled } = await import('../src/modules/billing/billingFreeze.js');
    const { BillingAccount, Invoice } = await import('../src/modules/billing/billing.models.js');
    const rToken = await login(h.baseUrl, 'price_reseller', 'Passw0rd!x');
    const pc = await createAs(rToken, 'lifecycle_customer');
    const cfg = await api(h.baseUrl, 'PATCH', `/billing/users/${pc.id}/config`, { token: rToken, body: { mode: 'postpaid', creditLimit: 1_000_000 } });
    assert.equal(cfg.status, 200, JSON.stringify(cfg.body));
    const customer = (await User.findById(pc.id))!;

    // Bill before → after goes UP for postpaid; fractional units (0.125 steps) are accepted.
    const a = await chargeUsage({ user: customer, serviceKey: 'url-preview', units: 2, description: 'a' });
    const b = await chargeUsage({ user: customer, serviceKey: 'url-preview', units: 0.125, description: 'b' });
    assert.equal(a.usage.balanceBefore, 0);
    assert.equal(a.usage.balanceAfter, a.usage.total);
    assert.equal(b.usage.balanceBefore, a.usage.total);
    assert.equal(b.usage.balanceAfter, a.usage.total + b.usage.total);
    assert.equal(b.usage.units, 0.125);
    await assert.rejects(chargeUsage({ user: customer, serviceKey: 'url-preview', units: 0.1, description: 'bad' }), /multiple of 0.125/);

    // Closing the cycle moves the bill to an invoice: current bill back to 0.
    const close = await api(h.baseUrl, 'POST', `/billing/users/${pc.id}/close-cycle`, { token: rToken });
    assert.equal(close.status, 200, JSON.stringify(close.body));
    const billed = a.usage.total + b.usage.total;
    let acct = (await BillingAccount.findOne({ userId: pc.id }).lean())!;
    assert.equal(acct.unbilled, 0);
    assert.equal(acct.outstanding, billed);

    // Overdue → spending frozen with a clear reason.
    await Invoice.updateOne({ _id: close.body.data._id }, { $set: { dueAt: new Date(Date.now() - 3_600_000) } });
    const r1 = await runBillingJobs(new Date());
    assert.ok(r1.frozen >= 1);
    acct = (await BillingAccount.findOne({ userId: pc.id }).lean())!;
    assert.equal(acct.state, 'frozen');
    assert.equal(acct.frozenReason, 'overdue');
    await assert.rejects(chargeUsage({ user: customer, serviceKey: 'url-preview', units: 1, description: 'c' }), /overdue invoice/);

    // Wallet funded → the next run auto-pays and lifts the overdue freeze.
    await api(h.baseUrl, 'POST', '/billing/transfers', { token: rToken, body: { toUserId: pc.id, amount: billed + 1_000 } });
    const r2 = await runBillingJobs(new Date());
    assert.ok(r2.autoPaid >= 1);
    acct = (await BillingAccount.findOne({ userId: pc.id }).lean())!;
    assert.equal(acct.state, 'active');
    assert.equal(acct.frozenReason, null);
    assert.equal(acct.outstanding, 0);
    assert.equal((await Invoice.findById(close.body.data._id).lean())!.status, 'paid');

    // A staff (manual) freeze is never lifted by a payment.
    await BillingAccount.updateOne({ userId: pc.id }, { $set: { state: 'frozen', frozenReason: 'manual' } });
    await unfreezeIfSettled(pc.id);
    assert.equal((await BillingAccount.findOne({ userId: pc.id }).lean())!.state, 'frozen');
  });

  test('transfers only reach managed accounts; super admin usage is free of balance changes', async () => {
    const rToken = await login(h.baseUrl, 'price_reseller', 'Passw0rd!x');
    const other = await api(h.baseUrl, 'GET', '/manage/users?q=cust_of_one', { token: rootToken });
    const res = await api(h.baseUrl, 'POST', '/billing/transfers', { token: rToken, body: { toUserId: other.body.data.items[0].id, amount: 100 } });
    assert.equal(res.status, 404);

    const { chargeUsage } = await import('../src/modules/billing/charge.service.js');
    const { User } = await import('../src/models/user.model.js');
    const root = (await User.findOne({ email: SUPER_ADMIN.email }))!;
    const r = await chargeUsage({ user: root, serviceKey: 'url-preview', units: 1000, description: 'owner usage' });
    assert.equal(r.usage.unlimited, true);
    assert.equal(r.usage.walletDebited, 0);
  });
});

describe('signed links', () => {
  test('read-scoped links cannot perform write actions', async () => {
    const { generateSignedUrlData } = await import('../src/modules/codeShare/signedLinks.js');
    const { CodeShare } = await import('../src/modules/codeShare/models/codeShare.model.js');
    const { User } = await import('../src/models/user.model.js');
    const owner = (await User.findOne({ username: 'mallory' }))!;
    const doc = await CodeShare.create({ createdBy: owner._id, title: 'snippet', totalLength: 0 });
    const read = generateSignedUrlData(String(doc._id), 'code-share', 5, 'read');
    const qs = `signature=${read.signature}&expiresAt=${read.expiresAt}&scope=read`;
    const view = await api(h.baseUrl, 'GET', `/public/api-service/code-share/${doc._id}?${qs}&action=read`);
    assert.equal(view.status, 200);
    const del = await api(h.baseUrl, 'POST', `/public/api-service/code-share/${doc._id}?${qs}`, { body: { action: 'delete' } });
    assert.equal(del.status, 403);
    const upgraded = await api(h.baseUrl, 'POST', `/public/api-service/code-share/${doc._id}?signature=${read.signature}&expiresAt=${read.expiresAt}&scope=write`, { body: { action: 'delete' } });
    assert.equal(upgraded.status, 401);
  });
});

describe('reseller portals (X-Reseller)', () => {
  test('customers can only use their own reseller portal; staff are exempt', async () => {
    const reseller = await createAs(rootToken, 'portal_reseller', 'reseller');
    const customer = await createAs(reseller.token, 'portal_customer');
    // Default portal (no header) refuses the reseller's customer with a hint.
    const wrong = await api(h.baseUrl, 'POST', '/auth/login', { body: { identifier: 'portal_customer', password: 'Passw0rd!x', ...(await captcha()) } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.code, 'WRONG_PORTAL');
    assert.equal((wrong.body.details as { resellerCode: string }).resellerCode, 'portal-reseller');
    // Service APIs enforce the same rule for an existing token.
    const cross = await api(h.baseUrl, 'GET', '/services', { token: customer.token, headers: { 'x-reseller': 'platform' } });
    assert.equal(cross.status, 403);
    const own = await api(h.baseUrl, 'GET', '/services', { token: customer.token });
    assert.equal(own.status, 200);
    // Staff may call from any portal.
    const staff = await api(h.baseUrl, 'GET', '/account/me', { token: rootToken, headers: { 'x-reseller': 'portal-reseller' } });
    assert.equal(staff.status, 200);
  });

  test('unknown portal codes resolve to the default reseller', async () => {
    const res = await fetch(`${h.baseUrl}/tenant`, { headers: { 'x-reseller': 'no-such-reseller' } });
    const json = await res.json() as { data: { code: string; isDefault: boolean } };
    assert.equal(json.data.code, 'platform');
    assert.equal(json.data.isDefault, true);
    assert.equal(res.headers.get('x-reseller-resolved'), 'platform');
  });

  test('sign-up through a reseller portal joins that reseller; without one joins the default', async () => {
    const viaPortal = await api(h.baseUrl, 'POST', '/auth/register', {
      headers: { 'x-reseller': 'portal-reseller' },
      body: { name: 'Portal Signup', username: 'portal_signup', email: 'portal_signup@test.local', password: 'Passw0rd!x', ...(await captcha()) },
    });
    assert.equal(viaPortal.status, 201);
    const { User } = await import('../src/models/user.model.js');
    const joined = await User.findOne({ username: 'portal_signup' });
    const reseller = await User.findOne({ username: 'portal_reseller' });
    assert.equal(String(joined!.parentId), String(reseller!._id));

    const direct = await User.findOne({ username: 'mallory' });
    const root = await User.findOne({ email: SUPER_ADMIN.email });
    assert.equal(String(direct!.parentId), String(root!._id));
  });

  test('resellers cannot create or manage other resellers', async () => {
    const rToken = await login(h.baseUrl, 'portal_reseller', 'Passw0rd!x');
    const res = await api(h.baseUrl, 'POST', '/manage/users', {
      token: rToken, body: { name: 'Sub', username: 'sub_reseller', email: 'sub@test.local', password: 'Passw0rd!x', role: 'reseller' },
    });
    assert.equal(res.status, 403);
  });
});

describe('authentication service for external platforms', () => {
  const pkce = async () => {
    const { createHash, randomBytes } = await import('node:crypto');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { verifier, challenge };
  };

  test('captcha API: challenge, single-use verification, key category and billing', async () => {
    const dev = await createAs(rootToken, 'captcha_dev');
    await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: dev.id, amount: 10 * M, reference: 'TEST-CAPTCHA' } });
    const key = await api(h.baseUrl, 'POST', '/keys', { token: dev.token, body: { name: 'site', category: 'auth' } });
    assert.equal(key.status, 201);
    const headers = { 'x-api-key': key.body.key.keyId, 'x-api-secret': key.body.secret as string };

    const chal = await api(h.baseUrl, 'POST', '/v1/captcha', { headers });
    assert.equal(chal.status, 201);
    assert.match(chal.body.data.image, /^data:image\/png;base64,/);

    // Wrong answer consumes the challenge; it cannot be retried.
    const wrong = await api(h.baseUrl, 'POST', '/v1/captcha/verify', { headers, body: { challengeId: chal.body.data.challengeId, answer: 'zzzz' } });
    assert.equal(wrong.body.data.success, false);
    const retry = await api(h.baseUrl, 'POST', '/v1/captcha/verify', { headers, body: { challengeId: chal.body.data.challengeId, answer: 'zzzz' } });
    assert.equal(retry.body.data.success, false);

    // Known-answer challenge bound to this owner verifies once.
    const { createCaptchaToken } = await import('../src/modules/auth/captcha.js');
    const { User } = await import('../src/models/user.model.js');
    const owner = await User.findOne({ username: 'captcha_dev' });
    const id = await createCaptchaToken('ABCD', String(owner!._id));
    const good = await api(h.baseUrl, 'POST', '/v1/captcha/verify', { headers, body: { challengeId: id, answer: 'abcd' } });
    assert.equal(good.body.data.success, true);

    // Another owner's key cannot verify this owner's challenges.
    const other = await createAs(rootToken, 'captcha_other');
    await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: other.id, amount: 10 * M, reference: 'TEST-OTHER' } });
    const okey = await api(h.baseUrl, 'POST', '/keys', { token: other.token, body: { name: 'x', category: 'auth' } });
    const id2 = await createCaptchaToken('WXYZ', String(owner!._id));
    const cross = await api(h.baseUrl, 'POST', '/v1/captcha/verify', {
      headers: { 'x-api-key': okey.body.key.keyId, 'x-api-secret': okey.body.secret as string }, body: { challengeId: id2, answer: 'WXYZ' },
    });
    assert.equal(cross.body.data.success, false);

    // Keys of another category are refused.
    const chatKey = await api(h.baseUrl, 'POST', '/keys', { token: dev.token, body: { name: 'c', category: 'chat' } });
    const refused = await api(h.baseUrl, 'POST', '/v1/captcha', { headers: { 'x-api-key': chatKey.body.key.keyId, 'x-api-secret': chatKey.body.secret as string } });
    assert.equal(refused.status, 403);
  });

  test('OAuth: register app, consent, code + PKCE exchange, ID token, userinfo, single-use codes', async () => {
    const dev = await createAs(rootToken, 'oauth_dev');
    await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: dev.id, amount: 10 * M, reference: 'TEST-OAUTH' } });
    const app = await api(h.baseUrl, 'POST', '/oauth/clients', { token: dev.token, body: { name: 'Acme App', redirectUris: ['https://acme.example/callback'] } });
    assert.equal(app.status, 201);
    const { clientId } = app.body.data.client;
    const clientSecret = app.body.data.clientSecret as string;

    const endUser = await createAs(rootToken, 'oauth_end_user');
    const { verifier, challenge } = await pkce();
    const params = { client_id: clientId, redirect_uri: 'https://acme.example/callback', response_type: 'code', scope: 'openid profile email', state: 'xyz', code_challenge: challenge, code_challenge_method: 'S256', nonce: 'n-1' };

    // Unregistered redirect URIs are rejected.
    const bad = await api(h.baseUrl, 'POST', '/oauth/authorize', { token: endUser.token, body: { ...params, redirect_uri: 'https://evil.example/cb' } });
    assert.equal(bad.status, 400);

    const consent = await api(h.baseUrl, 'GET', `/oauth/authorize?${new URLSearchParams(params)}`, { token: endUser.token });
    assert.equal(consent.body.data.appName, 'Acme App');
    const approved = await api(h.baseUrl, 'POST', '/oauth/authorize', { token: endUser.token, body: params });
    const redirect = new URL(approved.body.data.redirectTo);
    assert.equal(redirect.searchParams.get('state'), 'xyz');
    const code = redirect.searchParams.get('code')!;

    const exchange = (body: Record<string, string>) => fetch(`${h.baseUrl}/oauth/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(),
    });
    const base = { grant_type: 'authorization_code', code, redirect_uri: params.redirect_uri, client_id: clientId, client_secret: clientSecret };
    const wrongVerifier = await exchange({ ...base, code_verifier: 'x'.repeat(43) });
    assert.equal(wrongVerifier.status, 400);
    // The failed attempt consumed the code (single use) — start a fresh one.
    const again = await api(h.baseUrl, 'POST', '/oauth/authorize', { token: endUser.token, body: params });
    const code2 = new URL(again.body.data.redirectTo).searchParams.get('code')!;
    const tokenRes = await exchange({ ...base, code: code2, code_verifier: verifier });
    assert.equal(tokenRes.status, 200);
    const tokens = await tokenRes.json() as { access_token: string; id_token: string };

    const jwt = (await import('jsonwebtoken')).default;
    const claims = jwt.verify(tokens.id_token, clientSecret) as Record<string, unknown>;
    assert.equal(claims.aud, clientId);
    assert.equal(claims.nonce, 'n-1');
    assert.equal(claims.email, 'oauth_end_user@test.local');

    const info = await fetch(`${h.baseUrl}/oauth/userinfo`, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    const profile = await info.json() as { preferred_username: string };
    assert.equal(profile.preferred_username, 'oauth_end_user');

    const reuse = await exchange({ ...base, code: code2, code_verifier: verifier });
    assert.equal(reuse.status, 400);

    const discovery = await fetch(`${h.baseUrl.replace(/\/api$/, '')}/.well-known/openid-configuration`);
    assert.equal(discovery.status, 200);
  });
});

describe('external service billing', () => {
  test('unfunded owners are refused (402 for captcha, 503 temporarily_unavailable for sign-in)', async () => {
    const broke = await createAs(rootToken, 'broke_dev');
    const key = await api(h.baseUrl, 'POST', '/keys', { token: broke.token, body: { name: 'b', category: 'auth' } });
    const headers = { 'x-api-key': key.body.key.keyId, 'x-api-secret': key.body.secret as string };
    const chal = await api(h.baseUrl, 'POST', '/v1/captcha', { headers });
    const verify = await api(h.baseUrl, 'POST', '/v1/captcha/verify', { headers, body: { challengeId: chal.body.data.challengeId, answer: 'x' } });
    assert.equal(verify.status, 402);
  });
});

describe('error responses', () => {
  test('bad input gets a precise status and never leaks internals', async () => {
    const res = await api(h.baseUrl, 'GET', '/movies/not-a-valid-id');
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.doesNotMatch(String(res.body.message), /Cast to ObjectId|stack|at /);
    const missing = await api(h.baseUrl, 'GET', '/movies/6650c2aa0000000000000000');
    assert.ok([404, 200].includes(missing.status), `unexpected ${missing.status}`);
  });
});

describe('reseller website themes', () => {
  test('draft, publish and isolation between resellers', async () => {
    const a = await createAs(rootToken, 'theme_a', 'reseller');
    const b = await createAs(rootToken, 'theme_b', 'reseller');
    const customer = await createAs(a.token, 'theme_customer');

    const editor = await api(h.baseUrl, 'GET', '/theme/editor', { token: a.token });
    assert.equal(editor.status, 200);
    const theme = { ...editor.body.data.draft, colors: { ...editor.body.data.draft.colors, primary: '#ff0000' }, brand: { ...editor.body.data.draft.brand, siteName: 'Theme A' } };

    // Draft is invisible to visitors until published.
    const saved = await api(h.baseUrl, 'PUT', '/theme/editor/draft', { token: a.token, body: { theme, version: editor.body.data.version } });
    assert.equal(saved.status, 200);
    let live = await api(h.baseUrl, 'GET', '/theme', { headers: { 'x-reseller': 'theme-a' } });
    assert.notEqual(live.body.data.colors.primary, '#ff0000');

    // Stale versions are refused.
    const stale = await api(h.baseUrl, 'PUT', '/theme/editor/draft', { token: a.token, body: { theme, version: editor.body.data.version } });
    assert.equal(stale.status, 409);

    assert.equal((await api(h.baseUrl, 'POST', '/theme/editor/publish', { token: a.token })).status, 200);
    live = await api(h.baseUrl, 'GET', '/theme', { headers: { 'x-reseller': 'theme-a' } });
    assert.equal(live.body.data.brand.siteName, 'Theme A');
    // Other portals are untouched.
    const other = await api(h.baseUrl, 'GET', '/theme', { headers: { 'x-reseller': 'theme-b' } });
    assert.notEqual(other.body.data.brand.siteName, 'Theme A');

    // A reseller cannot edit another reseller's theme; customers cannot edit any.
    const { User } = await import('../src/models/user.model.js');
    const aDoc = await User.findOne({ username: 'theme_a' });
    const cross = await api(h.baseUrl, 'POST', `/theme/editor/publish?resellerId=${aDoc!._id}`, { token: b.token });
    assert.equal(cross.status, 403);
    assert.equal((await api(h.baseUrl, 'GET', '/theme/editor', { token: customer.token })).status, 403);
    // Staff may edit any reseller's theme.
    assert.equal((await api(h.baseUrl, 'GET', `/theme/editor?resellerId=${aDoc!._id}`, { token: rootToken })).status, 200);
  });

  test('theme values are strictly validated', async () => {
    const r = await createAs(rootToken, 'theme_c', 'reseller');
    const { body } = await api(h.baseUrl, 'GET', '/theme/editor', { token: r.token });
    const bad = (patch: object) => ({ ...body.data.draft, ...patch });
    for (const theme of [
      bad({ colors: { ...body.data.draft.colors, primary: 'red;}body{display:none' } }),
      bad({ brand: { ...body.data.draft.brand, logo: 'javascript:alert(1)' } }),
      bad({ typography: { ...body.data.draft.typography, bodyFont: 'Evil Font' } }),
    ]) {
      const res = await api(h.baseUrl, 'PUT', '/theme/editor/draft', { token: r.token, body: { theme } });
      assert.equal(res.status, 400);
    }
  });
});

describe('box office (counter sales)', () => {
  test('owner marks seats sold at the counter; online booking and other owners are blocked; voiding frees seats', async () => {
    const { User } = await import('../src/models/user.model.js');
    const { Theatre } = await import('../src/modules/movies/models/theatre.model.js');
    const { Screen } = await import('../src/modules/movies/models/screen.model.js');
    const { Movie } = await import('../src/modules/movies/models/movie.model.js');
    const { Showtime } = await import('../src/modules/movies/models/showtime.model.js');

    const owner = await createAs(rootToken, 'bo_owner');
    const rival = await createAs(rootToken, 'bo_rival');
    const buyer = await createAs(rootToken, 'bo_buyer');
    await User.updateMany({ username: { $in: ['bo_owner', 'bo_rival'] } }, { $set: { permissions: ['movies.operate'] } });

    const theatre = await Theatre.create({ name: 'Box Office Test', city: 'testville', address: '1 Main St', ownerId: owner.id, location: { type: 'Point', coordinates: [0, 0] } });
    const screen = await Screen.create({
      theatreId: theatre._id, name: 'Screen 1', totalCapacity: 4,
      layout: [{ type: 'row', name: 'A', columns: ['1', '2', '3', '4'].map((n) => ({ type: 'seat', name: n, priceGroup: 'standard' })) }],
    });
    const movie = await Movie.create({ title: 'Test', description: 'x', trailerUrl: 'https://x', posterUrl: 'https://x', backdropUrl: 'https://x', duration: 120, releaseDate: new Date(), language: 'English' });
    const start = new Date(Date.now() + 86_400_000);
    const show = await Showtime.create({ movieId: movie._id, theatreId: theatre._id, screenId: screen._id, startTime: start, endTime: new Date(start.getTime() + 7_200_000), format: '2D' });
    const path = `/movie-ops/showtimes/${show._id}/counter-sales`;

    const sale = await api(h.baseUrl, 'POST', path, { token: owner.token, body: { seatIds: ['A-1', 'A-2'], paymentMethod: 'cash', customerName: 'Walk-in' } });
    assert.equal(sale.status, 201, JSON.stringify(sale.body));
    assert.equal(sale.body.data.total, 300); // server-side price: 2 × standard ₹150

    // Same seat again (counter or online) is refused.
    assert.equal((await api(h.baseUrl, 'POST', path, { token: owner.token, body: { seatIds: ['A-2', 'A-3'] } })).status, 409);
    const online = await api(h.baseUrl, 'POST', '/booking/lock', { token: buyer.token, body: { showtimeId: String(show._id), seatIds: ['A-1'] } });
    assert.ok(online.status >= 400, 'online lock of a counter-sold seat must fail');
    // A-3 was not sold by the failed sale (atomic).
    assert.equal((await api(h.baseUrl, 'POST', '/booking/lock', { token: buyer.token, body: { showtimeId: String(show._id), seatIds: ['A-3'] } })).status, 201);

    // Another theatre owner can't sell or void here.
    assert.equal((await api(h.baseUrl, 'POST', path, { token: rival.token, body: { seatIds: ['A-4'] } })).status, 404);
    assert.equal((await api(h.baseUrl, 'DELETE', `/movie-ops/counter-sales/${sale.body.data.transactionId}`, { token: rival.token })).status, 404);

    const list = await api(h.baseUrl, 'GET', path, { token: owner.token });
    assert.equal(list.body.data.summary.tickets, 2);

    const voided = await api(h.baseUrl, 'DELETE', `/movie-ops/counter-sales/${sale.body.data.transactionId}`, { token: owner.token });
    assert.equal(voided.status, 200);
    assert.equal((await api(h.baseUrl, 'POST', '/booking/lock', { token: buyer.token, body: { showtimeId: String(show._id), seatIds: ['A-1'] } })).status, 201);
  });
});

// ─── Chat at scale: roles, announcement groups, caps, cursor-based reads ────

describe('chat groups (roles, settings, cursors)', () => {
  let rootId: string;
  const ids: Record<string, { id: string; token: string }> = {};
  let n = 0;
  const group = async (members: string[], extra: Record<string, unknown> = {}) => {
    n += 1;
    const res = await api(h.baseUrl, 'POST', '/chat/conversations', {
      token: rootToken,
      body: { type: 'group', title: `G${n}`, publicName: `scale-group-${n}-${Date.now() % 100000}`, participantIds: members, ...extra },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.conversation._id as string;
  };

  before(async () => {
    rootId = (await api(h.baseUrl, 'GET', '/account/me', { token: rootToken })).body.data.id;
    for (const u of ['chat_a', 'chat_b', 'chat_c']) ids[u] = await createAs(rootToken, u);
  });

  test('roles: members cannot remove others, admins can; owner leaving hands over ownership', async () => {
    const a = ids.chat_a!, b = ids.chat_b!, c = ids.chat_c!;
    const conv = await group([a.id, b.id, c.id]);

    // Plain member can neither remove nor add.
    assert.equal((await api(h.baseUrl, 'DELETE', `/chat/conversations/${conv}/participants/${b.id}`, { token: a.token })).status, 403);
    assert.equal((await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/participants`, { token: a.token, body: { userIds: [rootId] } })).status, 403);

    // Owner promotes a → admin; admin may remove a plain member but not the owner.
    assert.equal((await api(h.baseUrl, 'PATCH', `/chat/conversations/${conv}/members/${a.id}`, { token: rootToken, body: { role: 'admin' } })).status, 200);
    assert.equal((await api(h.baseUrl, 'DELETE', `/chat/conversations/${conv}/participants/${b.id}`, { token: a.token })).status, 200);
    assert.equal((await api(h.baseUrl, 'DELETE', `/chat/conversations/${conv}/participants/${rootId}`, { token: a.token })).status, 403);
    // Only the owner demotes admins.
    assert.equal((await api(h.baseUrl, 'PATCH', `/chat/conversations/${conv}/members/${a.id}`, { token: c.token, body: { role: 'member' } })).status, 403);

    const members = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/members`, { token: c.token });
    assert.equal(members.status, 200);
    assert.deepEqual(members.body.members.map((m: { role: string }) => m.role), ['owner', 'admin', 'member']);
    assert.equal(members.body.conversation.participantCount, 3);

    // Index-backed prefix search.
    const search = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/members?q=CHAT_C`, { token: c.token });
    assert.deepEqual(search.body.members.map((m: { username: string }) => m.username), ['chat_c']);

    // Owner leaves → the admin (a) becomes owner.
    const leave = await api(h.baseUrl, 'DELETE', `/chat/conversations/${conv}/participants/${rootId}`, { token: rootToken });
    assert.equal(leave.status, 200);
    assert.equal(leave.body.newOwnerId, a.id);
    const after = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/members`, { token: a.token });
    assert.equal(after.body.conversation.myRole, 'owner');
    assert.equal(after.body.conversation.participantCount, 2);
  });

  test('announcement groups: only owner/admins may post', async () => {
    const a = ids.chat_a!;
    const conv = await group([a.id], { settings: { onlyAdminsCanPost: true } });
    const denied = await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages`, { token: a.token, body: { text: 'hi all' } });
    assert.equal(denied.status, 403);
    const okPost = await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages`, { token: rootToken, body: { text: 'announcement' } });
    assert.equal(okPost.status, 201, JSON.stringify(okPost.body));
    // Members cannot change settings; the owner can turn it off.
    assert.equal((await api(h.baseUrl, 'PATCH', `/chat/conversations/${conv}/settings`, { token: a.token, body: { onlyAdminsCanPost: false } })).status, 403);
    const off = await api(h.baseUrl, 'PATCH', `/chat/conversations/${conv}/settings`, { token: rootToken, body: { onlyAdminsCanPost: false } });
    assert.equal(off.status, 200);
    assert.equal(off.body.settings.onlyAdminsCanPost, false);
  });

  test('max group size is enforced atomically', async () => {
    const a = ids.chat_a!, b = ids.chat_b!, c = ids.chat_c!;
    const conv = await group([a.id, b.id], { settings: { maxMembers: 3 } });
    const full = await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/participants`, { token: rootToken, body: { userIds: [c.id] } });
    assert.equal(full.status, 409);
    assert.equal(full.body.code, 'GROUP_FULL');
    const members = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/members`, { token: rootToken });
    assert.equal(members.body.conversation.participantCount, 3);
    // Creating over the cap is refused up-front.
    const tooBig = await api(h.baseUrl, 'POST', '/chat/conversations', {
      token: rootToken,
      body: { type: 'group', title: 'x', publicName: `too-big-${Date.now() % 100000}`, participantIds: [a.id, b.id, c.id], settings: { maxMembers: 2 } },
    });
    assert.equal(tooBig.status, 409);
  });

  test('unread counts and read receipts come from cursors (no MessageRead)', async () => {
    const mongoose = (await import('mongoose')).default;
    const a = ids.chat_a!, b = ids.chat_b!;
    const conv = await group([a.id, b.id]);
    const sent: string[] = [];
    for (const text of ['one', 'two', 'three']) {
      const r = await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages`, { token: rootToken, body: { text } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      sent.push(r.body.message._id);
      await new Promise((r2) => setTimeout(r2, 5)); // distinct createdAt
    }

    const before = await api(h.baseUrl, 'GET', '/chat/unread-counts', { token: a.token });
    assert.equal(before.body.counts[conv], 3);

    // Reading the 2nd message covers messages 1–2 (cursor), leaving 1 unread.
    const mark = await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages/read`, { token: a.token, body: { messageIds: [sent[1]] } });
    assert.deepEqual(mark.body.markedIds, [sent[1]]);
    assert.equal((await api(h.baseUrl, 'GET', '/chat/unread-counts', { token: a.token })).body.counts[conv], 1);
    // Re-marking older messages is a no-op.
    assert.deepEqual((await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages/read`, { token: a.token, body: { messageIds: [sent[0]] } })).body.markedIds, []);

    // Sender sees ticks derived from the highest other cursor.
    const page = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages?latest=true`, { token: rootToken });
    const status = Object.fromEntries(page.body.messages.map((m: { _id: string; deliveryStatus?: string }) => [m._id, m.deliveryStatus]));
    assert.equal(status[sent[0]!], 'read');
    assert.equal(status[sent[1]!], 'read');
    assert.equal(status[sent[2]!], 'sent');

    // Seen-by: count + names, from cursors.
    await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages/read`, { token: b.token, body: { messageIds: [sent[0]] } });
    const seen = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages/${sent[0]}/seen?names=5`, { token: rootToken });
    assert.equal(seen.body.count, 2);
    assert.equal(seen.body.readers.length, 2);
    assert.equal((await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages/${sent[2]}/seen`, { token: rootToken })).body.count, 0);

    const legacy = await mongoose.connection.db!.listCollections({ name: 'messagereads' }).toArray();
    assert.equal(legacy.length, 0, 'per-message read documents must not be created');
  });
});

// ─── Outgoing webhooks ───────────────────────────────────────────────────────

describe('outgoing webhooks', () => {
  test('signer: HMAC over timestamp.body, verifiable, tamper-evident', async () => {
    const { computeSignature, buildSignedHeaders, verifySignature, HEADERS, encryptSecret, decryptSecret } = await import('../src/modules/webhooks/webhook.signer.js');
    const { createHmac } = await import('node:crypto');
    const body = JSON.stringify({ id: 'evt_1', type: 'message.created', data: { text: 'héllo 👋' } });
    assert.equal(computeSignature('whsec_test', 1700000000, body), createHmac('sha256', 'whsec_test').update(`1700000000.${body}`).digest('hex'));

    const headers = buildSignedHeaders({ secret: 'whsec_test', eventId: 'evt_1', event: 'message.created', body, timestamp: 1700000000 });
    assert.equal(headers[HEADERS.ID], 'evt_1');
    assert.equal(headers[HEADERS.TIMESTAMP], '1700000000');
    assert.match(headers[HEADERS.SIGNATURE]!, /^sha256=[0-9a-f]{64}$/);
    assert.equal(verifySignature('whsec_test', headers, body, { nowSec: 1700000010 }), true);
    assert.equal(verifySignature('whsec_test', headers, body + ' ', { nowSec: 1700000010 }), false);
    assert.equal(verifySignature('other', headers, body, { nowSec: 1700000010 }), false);
    assert.equal(verifySignature('whsec_test', headers, body, { nowSec: 1700000000 + 3600 }), false, 'stale timestamps are rejected');
    assert.equal(decryptSecret(encryptSecret('whsec_roundtrip')), 'whsec_roundtrip');
  });

  test('queue layer degrades: tests skip, no Redis → inline, Redis → queue', async () => {
    const { chooseDeliveryMode } = await import('../src/modules/webhooks/webhook.queue.js');
    assert.equal(chooseDeliveryMode({ nodeEnv: 'test', redisReady: true }), 'skip');
    assert.equal(chooseDeliveryMode({ nodeEnv: 'production', redisReady: false }), 'inline');
    assert.equal(chooseDeliveryMode({ nodeEnv: 'production', redisReady: true }), 'queue');
  });

  test('endpoint CRUD: https only, secret shown once, rotate, owner-scoped, test + redeliver', async () => {
    const owner = await createAs(rootToken, 'wh_owner');
    const other = await createAs(rootToken, 'wh_other');
    const base = '/webhooks/endpoints';

    assert.equal((await api(h.baseUrl, 'POST', base, { token: owner.token, body: { url: 'http://example.com/hook', events: ['message.created'] } })).status, 400);
    assert.equal((await api(h.baseUrl, 'POST', base, { token: owner.token, body: { url: 'https://127.0.0.1/hook', events: ['message.created'] } })).status, 400);
    assert.equal((await api(h.baseUrl, 'POST', base, { token: owner.token, body: { url: 'https://example.com/hook', events: ['nope'] } })).status, 400);

    const created = await api(h.baseUrl, 'POST', base, { token: owner.token, body: { url: 'https://example.com/hook', events: ['message.created', 'ticket.created'] } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { endpoint, secret } = created.body.data;
    assert.match(secret, /^whsec_/);
    assert.equal(endpoint.active, true);

    const list = await api(h.baseUrl, 'GET', base, { token: owner.token });
    assert.equal(list.body.data.endpoints.length, 1);
    assert.equal(JSON.stringify(list.body).includes(secret), false, 'secret is never listed');

    assert.equal((await api(h.baseUrl, 'GET', `${base}/${endpoint.id}`, { token: other.token })).status, 404);
    const patched = await api(h.baseUrl, 'PATCH', `${base}/${endpoint.id}`, { token: owner.token, body: { events: ['member.added'], active: false } });
    assert.deepEqual(patched.body.data.endpoint.events, ['member.added']);
    assert.equal(patched.body.data.endpoint.active, false);
    await api(h.baseUrl, 'PATCH', `${base}/${endpoint.id}`, { token: owner.token, body: { active: true } });

    const rotated = await api(h.baseUrl, 'POST', `${base}/${endpoint.id}/rotate-secret`, { token: owner.token });
    assert.notEqual(rotated.body.data.secret, secret);

    const tested = await api(h.baseUrl, 'POST', `${base}/${endpoint.id}/test`, { token: owner.token });
    assert.equal(tested.status, 202);
    const deliveries = await api(h.baseUrl, 'GET', `${base}/${endpoint.id}/deliveries`, { token: owner.token });
    assert.equal(deliveries.body.data.deliveries[0].event, 'webhook.test');
    const re = await api(h.baseUrl, 'POST', `${base}/${endpoint.id}/deliveries/${tested.body.data.deliveryId}/redeliver`, { token: owner.token });
    assert.equal(re.status, 202);
    assert.equal((await api(h.baseUrl, 'POST', `${base}/${endpoint.id}/deliveries/${tested.body.data.deliveryId}/redeliver`, { token: other.token })).status, 404);

    assert.equal((await api(h.baseUrl, 'DELETE', `${base}/${endpoint.id}`, { token: owner.token })).status, 200);
    assert.equal((await api(h.baseUrl, 'GET', `${base}/${endpoint.id}`, { token: owner.token })).status, 404);
  });

  test('scoping: endpoints only receive events for conversations their owner can access', async () => {
    const { dispatchWebhookEvent } = await import('../src/modules/webhooks/webhook.publisher.js');
    const insider = await createAs(rootToken, 'wh_insider');
    const outsider = await createAs(rootToken, 'wh_outsider');
    for (const u of [insider, outsider]) {
      const r = await api(h.baseUrl, 'POST', '/webhooks/endpoints', { token: u.token, body: { url: 'https://example.com/in', events: ['message.created'] } });
      assert.equal(r.status, 201);
    }
    const conv = await api(h.baseUrl, 'POST', '/chat/conversations', {
      token: rootToken,
      body: { type: 'group', title: 'scoped', publicName: `scoped-${Date.now() % 100000}`, participantIds: [insider.id] },
    });
    const convId = conv.body.conversation._id as string;

    const deliveryIds = await dispatchWebhookEvent('message.created', { kind: 'conversation', conversationId: convId }, { text: 'x' });
    const { WebhookDelivery } = await import('../src/modules/webhooks/webhook.models.js');
    const rows = await WebhookDelivery.find({ _id: { $in: deliveryIds } }).lean();
    const owners = rows.map((r) => String(r.ownerId));
    assert.ok(owners.includes(insider.id), 'member receives the event');
    assert.ok(!owners.includes(outsider.id), 'non-member receives nothing');

    // Unsubscribed events reach nobody.
    assert.deepEqual(await dispatchWebhookEvent('member.removed', { kind: 'conversation', conversationId: convId }, {}), []);
  });
});

describe('chat message forwarding', () => {
  test('forward to 2 chats; privacy; non-member 404; announcement refused; system/deleted refused; >5 targets 400', async () => {
    const rootId = (await api(h.baseUrl, 'GET', '/account/me', { token: rootToken })).body.data.id as string;
    const x = await createAs(rootToken, 'fwd_x');
    const y = await createAs(rootToken, 'fwd_y');
    let k = 0;
    const mk = async (members: string[], extra: Record<string, unknown> = {}, token = rootToken) => {
      k += 1;
      const r = await api(h.baseUrl, 'POST', '/chat/conversations', { token, body: { type: 'group', title: `F${k}`, publicName: `fwd-${k}-${Date.now() % 100000}`, participantIds: members, ...extra } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body.conversation._id as string;
    };
    const src = await mk([x.id]);
    const t1 = await mk([y.id]);
    const t2 = await mk([y.id]);
    const secret = await mk([y.id]); // root + y only; x is not a member

    const sent = await api(h.baseUrl, 'POST', `/chat/conversations/${src}/messages`, { token: rootToken, body: { text: 'forward me' } });
    const msgId = sent.body.message._id as string;

    const fwd = await api(h.baseUrl, 'POST', `/chat/messages/${msgId}/forward`, { token: rootToken, body: { conversationIds: [t1, t2], note: 'fyi' } });
    assert.equal(fwd.status, 201, JSON.stringify(fwd.body));
    assert.equal(fwd.body.forwarded, 2);
    assert.ok(fwd.body.results.every((r: { ok: boolean; messageId?: string; noteMessageId?: string }) => r.ok && r.messageId && r.noteMessageId));

    const page = await api(h.baseUrl, 'GET', `/chat/conversations/${t1}/messages?latest=true`, { token: y.token });
    const copy = page.body.messages.find((m: { _id: string }) => m._id === fwd.body.results[0].messageId);
    assert.equal(copy.forwarded, true);
    assert.equal(copy.forwardCount, 1);
    assert.equal(copy.text, 'forward me');
    assert.equal('forwardedFromMessageId' in copy, false, 'source trace never exposed');
    assert.equal(JSON.stringify(copy).includes(src), false, 'source conversation never exposed');
    assert.equal(page.body.messages.find((m: { _id: string }) => m._id === msgId), undefined);

    // Re-forwarding the copy bumps forwardCount.
    const again = await api(h.baseUrl, 'POST', `/chat/messages/${copy._id}/forward`, { token: y.token, body: { conversationIds: [t2] } });
    // y has no funds → billing refusal is reported per target, nothing crashes.
    assert.ok([201, 402].includes(again.status), JSON.stringify(again.body));

    // Not a member of the source conversation → 404.
    const secretMsg = await api(h.baseUrl, 'POST', `/chat/conversations/${secret}/messages`, { token: rootToken, body: { text: 'private' } });
    assert.equal((await api(h.baseUrl, 'POST', `/chat/messages/${secretMsg.body.message._id}/forward`, { token: x.token, body: { conversationIds: [src] } })).status, 404);

    // Announcement group where the forwarder is a plain member → refused, nothing sent.
    const ann = await mk([x.id], { settings: { onlyAdminsCanPost: true } });
    const refused = await api(h.baseUrl, 'POST', `/chat/messages/${msgId}/forward`, { token: x.token, body: { conversationIds: [ann] } });
    assert.equal(refused.status, 403);

    // Deleted (system) source → refused.
    await api(h.baseUrl, 'DELETE', `/chat/conversations/${src}/messages/${msgId}`, { token: rootToken });
    assert.equal((await api(h.baseUrl, 'POST', `/chat/messages/${msgId}/forward`, { token: rootToken, body: { conversationIds: [t1] } })).status, 422);

    // More than 5 targets / duplicates → 400.
    assert.equal((await api(h.baseUrl, 'POST', `/chat/messages/${copy._id}/forward`, { token: rootToken, body: { conversationIds: [t1, t2, src, secret, ann, "000000000000000000000000"] } })).status, 400);
    assert.equal((await api(h.baseUrl, 'POST', `/chat/messages/${copy._id}/forward`, { token: rootToken, body: { conversationIds: [t1, t1] } })).status, 400);
  });
});

describe('realtime (socket.io)', () => {
  const open: ClientSocket[] = [];
  after(() => { for (const s of open) s.disconnect(); });

  /** Connect to a namespace; resolves on connect, rejects with the connect_error. */
  const connect = (ns: string, token?: string, extra: Record<string, unknown> = {}) =>
    new Promise<ClientSocket>((resolve, reject) => {
      const portal = token ? portalOf(token) : undefined;
      const s = ioClient(`${h.socketUrl}${ns}`, {
        transports: ['websocket'], reconnection: false, forceNew: true,
        auth: { ...(token ? { token } : {}), ...(portal ? { portal } : {}), ...extra },
      });
      open.push(s);
      s.once('connect', () => resolve(s));
      s.once('connect_error', (err) => { s.close(); reject(err); });
    });

  const ack = (s: ClientSocket, event: string, ...args: unknown[]) =>
    new Promise<{ ok: boolean; code?: string }>((resolve) => s.emit(event, ...args, resolve));

  /** Collect events of a name for `ms` milliseconds. */
  const collect = (s: ClientSocket, event: string, ms: number) =>
    new Promise<unknown[]>((resolve) => {
      const got: unknown[] = [];
      const fn = (p: unknown) => got.push(p);
      s.on(event, fn);
      setTimeout(() => { s.off(event, fn); resolve(got); }, ms);
    });

  test('unauthenticated / bad-token connects are rejected on private namespaces', async () => {
    for (const ns of ['/chat-list', '/notification-push', '/presence', '/support-list']) {
      await assert.rejects(connect(ns), (err: Error & { data?: { code?: string } }) => err.data?.code === 'UNAUTHORIZED');
    }
    await assert.rejects(connect('/chat-list', 'not-a-jwt'), (err: Error & { data?: { code?: string } }) => err.data?.code === 'UNAUTHORIZED');
    // Guestable namespace without guest credentials is refused too.
    await assert.rejects(connect('/chat-messages'), (err: Error & { data?: { code?: string } }) => err.data?.code === 'UNAUTHORIZED');
    // Public seat map accepts anonymous viewers; a valid token works everywhere.
    (await connect('/booking')).disconnect();
    (await connect('/chat-list', rootToken)).disconnect();
  });

  test('logging out disconnects the session’s live sockets', async () => {
    const u = await createAs(rootToken, 'rt_revoke');
    const s = await connect('/notification-push', u.token);
    const gone = new Promise<string>((resolve) => s.once('disconnect', resolve));
    const out = await api(h.baseUrl, 'POST', '/auth/logout', { token: u.token });
    assert.equal(out.status, 200);
    assert.equal(await Promise.race([gone, new Promise((r) => setTimeout(() => r('timeout'), 3000))]), 'io server disconnect');
    // The revoked token can no longer handshake.
    await assert.rejects(connect('/notification-push', u.token));
  });

  test('conversation rooms: members only; typing floods are rate limited', async () => {
    const a = await createAs(rootToken, 'rt_member');
    const outsider = await createAs(rootToken, 'rt_outsider');
    const conv = await api(h.baseUrl, 'POST', '/chat/conversations', {
      token: rootToken, body: { type: 'group', title: 'RT', publicName: `rt-${Date.now() % 100000}`, participantIds: [a.id] },
    });
    assert.equal(conv.status, 201, JSON.stringify(conv.body));
    const convId = conv.body.conversation._id as string;

    const sOut = await connect('/chat-messages', outsider.token);
    assert.deepEqual(await ack(sOut, 'join_conversation', convId), { ok: false, code: 'FORBIDDEN' });
    assert.deepEqual(await ack(sOut, 'join_conversation', 'not-an-id'), { ok: false, code: 'INVALID' });

    const sRoot = await connect('/chat-messages', rootToken);
    const sA = await connect('/chat-messages', a.token);
    assert.deepEqual(await ack(sRoot, 'join_conversation', convId), { ok: true });
    assert.deepEqual(await ack(sA, 'join_conversation', convId), { ok: true });

    // The outsider can't inject typing into a room it never joined.
    const typing = collect(sA, 'user_typing', 600);
    sOut.emit('typing', { conversationId: convId });
    for (let i = 0; i < 40; i++) sRoot.emit('typing', { conversationId: convId });
    const got = (await typing) as { userId: string; name: string }[];
    assert.ok(got.length >= 1 && got.length <= 6, `typing relayed ${got.length} times`);
    // Identity comes from the session, not the payload.
    assert.ok(got.every((p) => p.name && p.userId !== outsider.id));

    // Join spam is throttled per socket.
    const results = await Promise.all(Array.from({ length: 40 }, () => ack(sA, 'join_conversation', convId)));
    assert.ok(results.some((r) => r.code === 'RATE_LIMITED'));
  });

  test('clients cannot spoof seat state; only server-side changes are broadcast', async () => {
    const { Showtime } = await import('../src/modules/movies/models/showtime.model.js');
    const { emitSeatEvent } = await import('../src/socket/index.js');
    const mongoose = (await import('mongoose')).default;
    const start = new Date(Date.now() + 86_400_000);
    const show = await Showtime.create({
      movieId: new mongoose.Types.ObjectId(), theatreId: new mongoose.Types.ObjectId(), screenId: new mongoose.Types.ObjectId(),
      startTime: start, endTime: new Date(start.getTime() + 7_200_000), format: '2D',
    });
    const id = String(show._id);

    const viewer = await connect('/booking');
    const attacker = await connect('/booking', rootToken);
    assert.deepEqual(await ack(viewer, 'join_showtime', id), { ok: true });
    assert.deepEqual(await ack(attacker, 'join_showtime', id), { ok: true });
    assert.deepEqual(await ack(viewer, 'join_showtime', String(new mongoose.Types.ObjectId())), { ok: false, code: 'NOT_FOUND' });

    const spoofed = collect(viewer, 'seat_locked', 500);
    attacker.emit('lock_seat', { showtimeId: id, seatId: 'A1' });
    attacker.emit('release_seat', { showtimeId: id, seatId: 'A2' });
    assert.equal((await spoofed).length, 0);

    const real = collect(viewer, 'seat_locked', 500);
    emitSeatEvent(id, 'seat_locked', { seatId: 'A3', status: 'locked' });
    assert.deepEqual(await real, [{ seatId: 'A3', status: 'locked' }]);
  });

  test('expired access token → TOKEN_EXPIRED; refreshed token reconnects', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    await createAs(rootToken, 'rt_expiry');
    const res = await api(h.baseUrl, 'POST', '/auth/login', { body: { identifier: 'rt_expiry', password: 'Passw0rd!x', ...(await captcha()) } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { token, refreshToken } = res.body as unknown as { token: string; refreshToken: string };
    const { iat: _iat, exp: _exp, ...claims } = jwt.decode(token) as Record<string, unknown>;
    const expired = jwt.sign({ ...claims, iat: Math.floor(Date.now() / 1000) - 120, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET!);
    await assert.rejects(connect('/presence', expired), (err: Error & { data?: { code?: string } }) => err.data?.code === 'TOKEN_EXPIRED');
    const fresh = await api(h.baseUrl, 'POST', '/auth/refresh', { body: { refreshToken } });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    (await connect('/presence', fresh.body.token as string)).disconnect();
  });
});

describe('chat message info (group read receipts)', () => {
  test('readers / notRead / joined-after excluded / 403 on others; readByAll ticks', async () => {
    const a = await createAs(rootToken, 'info_a');
    const b = await createAs(rootToken, 'info_b');
    const c = await createAs(rootToken, 'info_c');
    const g = await api(h.baseUrl, 'POST', '/chat/conversations', {
      token: rootToken, body: { type: 'group', title: 'info', publicName: `info-${Date.now() % 100000}`, participantIds: [a.id, b.id] },
    });
    const conv = g.body.conversation._id as string;
    const m1 = (await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages`, { token: rootToken, body: { text: 'hello' } })).body.message._id as string;
    await new Promise((r) => setTimeout(r, 10));
    assert.equal((await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/participants`, { token: rootToken, body: { userIds: [c.id] } })).status, 200);

    await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages/read`, { token: a.token, body: { messageIds: [m1] } });
    await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages/read`, { token: c.token, body: { messageIds: [m1] } }); // joined after: ignored

    const info = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages/${m1}/info`, { token: rootToken });
    assert.equal(info.status, 200, JSON.stringify(info.body));
    assert.equal(info.body.totalRecipients, 2);
    assert.equal(info.body.readCount, 1);
    assert.equal(info.body.deliveredSupported, false);
    assert.deepEqual(info.body.readers.map((r: { userId: string }) => r.userId), [a.id]);
    assert.ok(info.body.readers[0].readAt);
    assert.deepEqual(info.body.notRead.map((r: { userId: string }) => r.userId), [b.id]);

    // Paging: limit=1 still returns cursors.
    const paged = await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages/${m1}/info?limit=1`, { token: rootToken });
    assert.equal(paged.body.readers.length, 1);

    // Not your message → 403.
    assert.equal((await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages/${m1}/info`, { token: a.token })).status, 403);

    const tick = async () => (await api(h.baseUrl, 'GET', `/chat/conversations/${conv}/messages?latest=true`, { token: rootToken }))
      .body.messages.find((m: { _id: string }) => m._id === m1);
    let t = await tick();
    assert.equal(t.readByAll, false);
    assert.equal(t.readCount >= 1, true);
    await api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages/read`, { token: b.token, body: { messageIds: [m1] } });
    t = await tick();
    assert.equal(t.readByAll, true);
    assert.equal(t.readCount, 2);
  });
});

describe('chatbot v2', () => {
  type Def = import('../src/modules/chatbot/definition.schema.js').BotDefinition;
  const base = async (): Promise<Def> => (await import('../src/modules/chatbot/definition.schema.js')).emptyDefinition();
  const ctx = { firstContact: false, system: { 'user.name': 'Ann' }, inHours: true };
  const P = { x: 0, y: 0 };

  test('trigger matching: keyword modes, fuzzy phrases, pattern safety, indexed == linear', async () => {
    const m = await import('../src/modules/chatbot/engine/match.js');
    const kw = (match: 'exact' | 'contains' | 'startsWith', v: string) => ({ id: v, type: 'keyword' as const, match, values: [v], flowId: 'f', priority: 0, enabled: true });
    assert.equal(m.keywordMatches('Hours', 'exact', '  hours! '), true);
    assert.equal(m.keywordMatches('hours', 'exact', 'opening hours'), false);
    assert.equal(m.keywordMatches('hour', 'contains', 'what are your hours'), false); // whole words only
    assert.equal(m.keywordMatches('hours', 'contains', 'What are your HOURS?'), true);
    assert.equal(m.keywordMatches('ref', 'startsWith', 'refund please'), true);
    assert.equal(m.phraseMatches('cancel my booking', 'pls cancell my bookng'), true); // typos within tolerance
    assert.equal(m.phraseMatches('cancel my booking', 'book a ticket'), false);
    const unsafe = { id: 'p', type: 'pattern' as const, values: ['(a+)+$'], flowId: 'f', priority: 0, enabled: true };
    const t0 = Date.now();
    assert.equal(m.triggerMatches(unsafe, 'a'.repeat(5000) + '!'), false); // never evaluated
    assert.ok(Date.now() - t0 < 50);
    const triggers = [kw('exact', 'menu'), kw('contains', 'refund'), kw('startsWith', 'book'), { ...kw('contains', 'help'), priority: 9 },
      { id: 'ph', type: 'phrases' as const, values: ['opening hours'], flowId: 'f', priority: 0, enabled: true },
      { id: 'pt', type: 'pattern' as const, values: ['^order\\s*#?\\d{4,}$'], flowId: 'f', priority: 0, enabled: true }];
    for (const input of ['menu', 'MENU please', 'I want a refund', 'booking for 2', 'help with refund', 'openning hours?', 'order #12345', 'nothing here'])
      assert.equal(m.matchTrigger(triggers, input)?.id ?? null, m.findTrigger(triggers, input)?.id ?? null, input);
    assert.equal(m.matchTrigger(triggers, 'help with refund')?.id, 'help'); // priority wins

    const { validateDefinition } = await import('../src/modules/chatbot/engine/validate.js');
    const def = await base();
    def.flows = [{ id: 'f', name: 'F', startNodeId: 'n', nodes: [{ id: 'n', type: 'message', position: P, data: { text: 'x' } }] }];
    def.triggers = [unsafe, kw('contains', 'refund'), { ...kw('exact', 'refund please'), id: 'shadowed' }];
    const codes = validateDefinition(def).map((i) => i.code);
    assert.ok(codes.includes('unsafe_pattern') && codes.includes('trigger_shadowed'), codes.join());
  });

  test('engine: question validation + retries, condition branches, set variable, jump, end, step bound', async () => {
    const { runTurn, MAX_STEPS } = await import('../src/modules/chatbot/engine/engine.js');
    const def = await base();
    def.triggers = [{ id: 't', type: 'keyword', match: 'exact', values: ['go'], flowId: 'main', priority: 0, enabled: true }];
    def.flows = [
      { id: 'main', name: 'Main', startNodeId: 'q', nodes: [
        { id: 'q', type: 'question', position: P, data: { text: 'Your age?', variable: 'age', validation: 'number', retries: 1, errorText: 'Numbers only', next: 'c', onFail: 'bye' } },
        { id: 'c', type: 'condition', position: P, data: { rules: [{ id: 'r', variable: 'age', op: 'gt', value: '17', next: 's' }], elseNext: 'minor' } },
        { id: 's', type: 'set', position: P, data: { assignments: [{ variable: 'tier', value: 'adult-{{age}}' }], next: 'j' } },
        { id: 'j', type: 'jump', position: P, data: { flowId: 'done' } },
        { id: 'minor', type: 'end', position: P, data: { message: 'Sorry {{user.name}}, adults only.' } },
        { id: 'bye', type: 'end', position: P, data: { message: 'Giving up.' } },
      ] },
      { id: 'done', name: 'Done', startNodeId: 'd', nodes: [{ id: 'd', type: 'end', position: P, data: { message: 'Welcome, {{tier}}!' } }] },
    ];
    let r = await runTurn(def, null, 'go', ctx);
    assert.equal(r.outcome, 'awaiting');
    assert.equal(r.outputs[0]!.text, 'Your age?');
    r = await runTurn(def, r.state, 'old', ctx);
    assert.deepEqual([r.outcome, r.outputs[0]!.text], ['awaiting', 'Numbers only (1 try left)']);
    const fail = await runTurn(def, r.state, 'still no', ctx); // retries exhausted → onFail
    assert.deepEqual([fail.outcome, fail.outputs[0]!.text], ['completed', 'Giving up.']);
    const adult = await runTurn(def, r.state, '42', ctx);
    assert.equal(adult.outputs[0]!.text, 'Welcome, adult-42!');
    assert.equal(adult.state.vars.tier, 'adult-42');
    const minor = await runTurn(def, (await runTurn(def, null, 'go', ctx)).state, '12', ctx);
    assert.equal(minor.outputs[0]!.text, 'Sorry Ann, adults only.');

    // A loop with no input is cut off at the step bound — and publish validation catches it.
    const loop = await base();
    loop.triggers = [{ id: 't', type: 'keyword', match: 'exact', values: ['loop'], flowId: 'l', priority: 0, enabled: true }];
    loop.flows = [{ id: 'l', name: 'L', startNodeId: 'a', nodes: [
      { id: 'a', type: 'set', position: P, data: { assignments: [{ variable: 'x', value: '1' }], next: 'b' } },
      { id: 'b', type: 'jump', position: P, data: { flowId: 'l' } },
    ] }];
    const lr = await runTurn(loop, null, 'loop', ctx);
    assert.equal(lr.outcome, 'step_limit');
    assert.equal(lr.trace.length, MAX_STEPS);
    const { validateDefinition } = await import('../src/modules/chatbot/engine/validate.js');
    assert.ok(validateDefinition(loop).some((i) => i.code === 'silent_cycle' && i.level === 'error'));

    // Low-confidence fallback suggests close answers instead of a dead end.
    const faq = (await import('../src/modules/chatbot/bot.templates.js')).buildTemplate('faq');
    const fb = await runTurn(faq, null, 'what about prices', ctx);
    assert.equal(fb.outcome, 'fallback');
    assert.match(fb.outputs[0]!.text, /Did you mean .*pric/);
    assert.equal(fb.unmatched, true);
  });

  test('FAQ parser: Q/A, CSV, blocks; apply creates phrase triggers + answers', async () => {
    const { parseFaq, applyFaq } = await import('../src/modules/chatbot/engine/faq.js');
    const qa = parseFaq('Q: What are your opening hours?\nA: 9 to 11.\nQ: Do you sell gift cards?\nA: Yes,\nat the counter.');
    assert.equal(qa.format, 'qa');
    assert.deepEqual(qa.entries.map((e) => e.answer), ['9 to 11.', 'Yes,\nat the counter.']);
    assert.deepEqual(qa.entries[0]!.keywords, ['opening', 'hours']);
    const csv = parseFaq('question,answer,keywords\n"Parking, is it free?",Yes for 3 hours,parking|car\nRefunds?,Up to 2h before,refund');
    assert.equal(csv.format, 'csv');
    assert.equal(csv.entries[0]!.question, 'Parking, is it free?');
    assert.deepEqual(csv.entries[0]!.keywords, ['parking', 'car']);
    const blocks = parseFaq('Where are you?\nMain street 1\n\nCan I bring food?\nNo outside food.');
    assert.deepEqual([blocks.format, blocks.entries.length], ['blocks', 2]);
    const def = applyFaq(await base(), csv.entries);
    assert.equal(def.flows.length, 2);
    assert.equal(def.triggers[0]!.type, 'phrases');
    const { runTurn } = await import('../src/modules/chatbot/engine/engine.js');
    assert.equal((await runTurn(def, null, 'is parking free', ctx)).outputs[0]!.text, 'Yes for 3 hours');
  });

  test('performance: 500 FAQ triggers — matching and a full turn stay well under budget', async () => {
    const { matchTrigger, compileTriggers } = await import('../src/modules/chatbot/engine/match.js');
    const { runTurn } = await import('../src/modules/chatbot/engine/engine.js');
    const words = 'ticket refund parking popcorn seat imax screen offer coupon member card wallet payment show movie theatre snack drink child senior student wheelchair locker lost found'.split(' ');
    const def = await base();
    def.flows = [{ id: 'f', name: 'F', startNodeId: 'n', nodes: [{ id: 'n', type: 'message', position: P, data: { text: 'answer' } }] }];
    for (let i = 0; i < 500; i++) {
      const a = words[i % words.length]!, b = words[(i * 7 + 3) % words.length]!;
      def.triggers.push(i % 2
        ? { id: `p${i}`, type: 'phrases', values: [`${a} ${b} question ${i}`, `${b} ${a}`], flowId: 'f', priority: i % 5, enabled: true }
        : { id: `k${i}`, type: 'keyword', match: i % 4 ? 'contains' : 'exact', values: [`${a}${i}`, `${b} ${i}`], flowId: 'f', priority: i % 5, enabled: true });
    }
    let t = performance.now();
    compileTriggers(def.triggers);
    const compileMs = performance.now() - t;
    const inputs = Array.from({ length: 1000 }, (_, i) => `hi I have a question about ${words[i % words.length]} and ${words[(i * 3) % words.length]} ${i % 50} pls`);
    const times: number[] = [];
    for (const s of inputs) { t = performance.now(); matchTrigger(def.triggers, s); times.push(performance.now() - t); }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)]!, max = times[times.length - 1]!;
    t = performance.now();
    for (const s of inputs.slice(0, 200)) await runTurn(def, null, s, ctx);
    const turnAvg = (performance.now() - t) / 200;
    console.log(`  [chatbot perf] 500 triggers: compile=${compileMs.toFixed(1)}ms match p95=${p95.toFixed(3)}ms max=${max.toFixed(2)}ms turn avg=${turnAvg.toFixed(3)}ms`);
    assert.ok(p95 < 50, `match p95 ${p95}ms`);
    assert.ok(turnAvg < 50, `turn avg ${turnAvg}ms`);
  });

  let owner: { id: string; token: string };
  let botId: string;

  test('API: create from template, publish validation (422), versions + rollback, ownership', async () => {
    owner = await createAs(rootToken, 'bot_owner');
    const outsider = await createAs(rootToken, 'bot_outsider');
    const res = await api(h.baseUrl, 'POST', '/chatbots', { token: owner.token, body: { name: 'Help', template: 'faq' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    botId = res.body.data.bot.id;
    assert.equal(res.body.data.bot.ownerId, owner.id);
    assert.equal(res.body.data.bot.status, 'draft');
    const mass = await api(h.baseUrl, 'POST', '/chatbots', { token: owner.token, body: { name: 'X', ownerId: outsider.id } });
    assert.equal(mass.body.data.bot.ownerId, owner.id); // mass-assignment ignored

    assert.equal((await api(h.baseUrl, 'GET', `/chatbots/${botId}`, { token: outsider.token })).status, 404);
    assert.equal((await api(h.baseUrl, 'GET', `/chatbots/${botId}`, { token: rootToken })).status, 200); // staff
    const r = await createAs(rootToken, 'bot_reseller', 'reseller');
    const sub = await createAs(r.token, 'bot_sub');
    const subBot = await api(h.baseUrl, 'POST', '/chatbots', { token: sub.token, body: { name: 'Sub bot' } });
    assert.equal(subBot.status, 201, JSON.stringify(subBot.body));
    assert.equal((await api(h.baseUrl, 'GET', `/chatbots/${subBot.body.data.bot.id}`, { token: r.token })).status, 200); // reseller subtree
    assert.equal((await api(h.baseUrl, 'GET', `/chatbots/${subBot.body.data.bot.id}`, { token: outsider.token })).status, 404);

    const got = await api(h.baseUrl, 'GET', `/chatbots/${botId}`, { token: owner.token });
    const draft = got.body.data.draft;
    const broken = structuredClone(draft);
    broken.triggers[0].flowId = 'nope';
    let save = await api(h.baseUrl, 'PUT', `/chatbots/${botId}/draft`, { token: owner.token, body: { definition: broken, revision: got.body.data.bot.draftRevision } });
    assert.equal(save.status, 200, JSON.stringify(save.body));
    assert.ok(save.body.data.issues.some((i: { code: string }) => i.code === 'missing_flow'));
    const stale = await api(h.baseUrl, 'PUT', `/chatbots/${botId}/draft`, { token: owner.token, body: { definition: draft, revision: 0 } });
    assert.equal(stale.status, 409);
    const pub = await api(h.baseUrl, 'POST', `/chatbots/${botId}/publish`, { token: owner.token, body: {} });
    assert.equal(pub.status, 422);
    assert.ok(pub.body.details.issues.length);

    save = await api(h.baseUrl, 'PUT', `/chatbots/${botId}/draft`, { token: owner.token, body: { definition: draft, revision: save.body.data.revision } });
    const v1 = await api(h.baseUrl, 'POST', `/chatbots/${botId}/publish`, { token: owner.token, body: { note: 'first' } });
    assert.equal(v1.status, 200, JSON.stringify(v1.body));
    assert.deepEqual([v1.body.data.version, v1.body.data.bot.status], [1, 'live']);
    const changed = structuredClone(draft);
    changed.flows.find((f: { id: string }) => f.id === 'hours').nodes[0].data.text = 'Open 24/7 now';
    await api(h.baseUrl, 'PUT', `/chatbots/${botId}/draft`, { token: owner.token, body: { definition: changed, revision: save.body.data.revision } });
    const v2 = await api(h.baseUrl, 'POST', `/chatbots/${botId}/publish`, { token: owner.token, body: {} });
    assert.equal(v2.body.data.version, 2);
    const live = await api(h.baseUrl, 'POST', `/chatbots/${botId}/test`, { token: owner.token, body: { source: 'live', input: 'hours' } });
    assert.equal(live.body.data.outputs[0].text, 'Open 24/7 now');
    const rb = await api(h.baseUrl, 'POST', `/chatbots/${botId}/versions/1/rollback`, { token: owner.token, body: {} });
    assert.equal(rb.body.data.bot.liveVersion, 1);
    const after = await api(h.baseUrl, 'POST', `/chatbots/${botId}/test`, { token: owner.token, body: { source: 'live', input: 'hours' } });
    assert.match(after.body.data.outputs[0].text, /9:00/);
    const versions = await api(h.baseUrl, 'GET', `/chatbots/${botId}/versions`, { token: owner.token });
    assert.deepEqual(versions.body.data.versions.map((v: { version: number; live: boolean }) => [v.version, v.live]), [[2, false], [1, true]]);

    // A second bot cannot go live on the same channel.
    const other = await api(h.baseUrl, 'POST', '/chatbots', { token: owner.token, body: { name: 'Other', template: 'blank' } });
    const clash = await api(h.baseUrl, 'POST', `/chatbots/${other.body.data.bot.id}/publish`, { token: owner.token, body: {} });
    assert.equal(clash.status, 409);
  });

  test('test-run is a simulation: no billing, nothing sent', async () => {
    const { UsageRecord } = await import('../src/modules/billing/billing.models.js');
    const before = await UsageRecord.countDocuments({ serviceKey: 'chatbot' });
    const r = await api(h.baseUrl, 'POST', `/chatbots/${botId}/test`, { token: owner.token, body: { input: 'pricing' } });
    assert.equal(r.status, 200, JSON.stringify(r.body)); // owner has no balance yet — still works
    assert.match(r.body.data.outputs[0].text, /₹150/);
    assert.equal(await UsageRecord.countDocuments({ serviceKey: 'chatbot' }), before);
  });

  test('conversation UX: menu after each answer, help, escalation, varied fallbacks, question retries', async () => {
    const { runTurn } = await import('../src/modules/chatbot/engine/engine.js');
    const { buildTemplate } = await import('../src/modules/chatbot/bot.templates.js');
    const faq = buildTemplate('faq');
    const labels = (r: { outputs: { buttons?: { label: string }[] }[] }) => r.outputs.flatMap((o) => o.buttons ?? []).map((b) => b.label);
    const live = { ...ctx, inSession: true };

    // welcome → "Pricing" → answer + the menu again → "Opening hours" works without typing a phrase.
    let r = await runTurn(faq, null, '', { ...live, firstContact: true });
    assert.ok(labels(r).includes('Pricing'));
    r = await runTurn(faq, r.state, 'Pricing', live);
    assert.match(r.outputs[0]!.text, /₹150/);
    assert.deepEqual(labels(r).slice(0, 2), ['Opening hours', 'Pricing']);
    assert.ok(labels(r).includes("That's all"));
    r = await runTurn(faq, r.state, 'Opening hours', live);
    assert.match(r.outputs[0]!.text, /9:00/);
    r = await runTurn(faq, r.state, "That's all", live);
    assert.equal(r.outcome, 'completed');
    assert.equal(r.state.awaiting, false);
    // Session over: unmatched input gets no reply; a phrase starts a new one.
    const quiet = await runTurn(faq, r.state, 'blah blah', { ...ctx, inSession: false });
    assert.deepEqual([quiet.outcome, quiet.outputs.length], ['idle', 0]);
    assert.match((await runTurn(faq, r.state, 'pricing', { ...ctx, inSession: false })).outputs[0]!.text, /₹150/);

    // "help" shows the main menu (built-in command), even outside a session.
    const help = await runTurn(faq, null, 'Help', { ...ctx, inSession: false });
    assert.ok(labels(help).includes('Opening hours'));

    // Two misses → offer a person; never the same fallback text twice in a row; third → hand-over.
    const lead = buildTemplate('lead');
    let s = null as Awaited<ReturnType<typeof runTurn>>['state'] | null;
    const texts: string[] = [];
    let f = await runTurn(faq, s, 'zzqx', live); texts.push(f.outputs[0]!.text); s = f.state;
    f = await runTurn(faq, s, 'qqzz', live); texts.push(f.outputs[0]!.text); s = f.state;
    assert.notEqual(texts[0], texts[1]);
    assert.match(texts[1]!, /connect you with the team/);
    assert.ok(labels(f).includes('Yes, connect me'));
    f = await runTurn(faq, s, 'Yes, connect me', live);
    assert.equal(f.outcome, 'handoff');

    // Question validation: specific error + tries left, then recovery options (never the generic fallback).
    let q = await runTurn(lead, null, '', { ...live, firstContact: true }); // "What should I call you?"
    q = await runTurn(lead, q.state, 'Ann', live); // → email question
    q = await runTurn(lead, q.state, 'not-an-email', live);
    assert.match(q.outputs[0]!.text, /doesn’t look like an email.*\(2 tries left\)/);
    q = await runTurn(lead, q.state, 'still bad', live);
    q = await runTurn(lead, q.state, 'nope', live);
    assert.deepEqual(labels(q), ['Skip this question', 'Talk to a person']);
    q = await runTurn(lead, q.state, 'Skip this question', live);
    assert.ok(labels(q).includes('Pricing')); // continued to the next step
  });

  test('live runtime: binding scope, reply via chat path, metering, idempotency, handoff + live agent control', async () => {
    const customer = await createAs(rootToken, 'bot_customer');
    const outsider = await createAs(rootToken, 'bot_stranger');
    for (const uid of [owner.id, customer.id, outsider.id])
      assert.equal((await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: uid, amount: 2 * M, reference: `BOT-${uid}` } })).status, 201);
    const { ChatMessage } = await import('../src/modules/chat/models/chat.model.js');
    const { UsageRecord } = await import('../src/modules/billing/billing.models.js');
    const waitFor = async <T>(fn: () => Promise<T | null | undefined | false>, ms = 5000): Promise<T> => {
      const end = Date.now() + ms;
      for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); }
    };
    const botReplies = (conv: string) => ChatMessage.countDocuments({ conversationId: conv, contentType: 'bot' });
    const send = (token: string, conv: string, text: string) => api(h.baseUrl, 'POST', `/chat/conversations/${conv}/messages`, { token, body: { text } });
    const settle = () => new Promise((r) => setTimeout(r, 400));

    // 1. An ordinary human↔human DM with the owner: the live bot never answers.
    const dm = (await api(h.baseUrl, 'POST', '/chat/conversations', { token: outsider.token, body: { type: 'direct', participantIds: [owner.id] } })).body.conversation._id as string;
    await send(outsider.token, dm, 'what are your opening hours');
    await settle();
    assert.equal(await botReplies(dm), 0);

    // 2. A conversation explicitly bound to the bot.
    const conv = (await api(h.baseUrl, 'POST', '/chat/conversations', { token: customer.token, body: { type: 'direct', participantIds: [owner.id] } })).body.conversation._id as string;
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${botId}/bindings`, { token: customer.token, body: { conversationId: conv } })).status, 404); // not theirs
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${botId}/bindings`, { token: owner.token, body: { conversationId: conv } })).status, 201);
    const t0 = Date.now();
    const sent = await send(customer.token, conv, 'what are your opening hours');
    assert.ok(sent.status < 300, JSON.stringify(sent.body));
    const reply = await waitFor(() => ChatMessage.findOne({ conversationId: conv, contentType: 'bot' }).sort({ createdAt: 1 }).lean());
    console.log(`  [chatbot e2e] reply stored ${Date.now() - t0}ms after the send request started`);
    assert.match(reply.text, /9:00/);
    assert.equal(reply.bot?.v, 1);
    const userMsg = await ChatMessage.findOne({ conversationId: conv, senderId: customer.id }).lean();
    assert.ok(reply.createdAt > userMsg!.createdAt, 'reply sorts after the trigger');
    await waitFor(() => UsageRecord.countDocuments({ serviceKey: 'chatbot', userId: owner.id }));

    // Same message again (retry / another node) → no extra reply. The owner writing never triggers the bot.
    const { handleIncomingMessage } = await import('../src/modules/chatbot/bot.runtime.js');
    await waitFor(async () => (await botReplies(conv)) >= 2); // answer + "Anything else?" menu
    const before = await botReplies(conv);
    await handleIncomingMessage({ conversationId: conv, messageId: String(userMsg!._id), text: userMsg!.text, senderId: customer.id, senderName: 'x' });
    await send(owner.token, conv, 'hours');
    await settle();
    assert.equal(await botReplies(conv), before);

    // 3. "agent" → hand-over: ticket opened, conversation waiting, bot silent (one queue notice at most).
    const { Issue } = await import('../src/modules/support/support.model.js');
    await send(customer.token, conv, 'agent');
    await waitFor(() => Issue.findOne({ category: 'chatbot', userId: customer.id }).lean());
    const ctl = await waitFor(async () => { const r = await api(h.baseUrl, 'GET', `/chatbots/conversations/${conv}/control`, { token: customer.token }); return r.body.data?.mode === 'waiting' ? r : null; });
    assert.equal(ctl.body.data.assignedTo, null);
    const queue = await api(h.baseUrl, 'GET', '/chatbots/handoffs?status=waiting', { token: owner.token });
    assert.ok(queue.body.data.items.some((i: { conversationId: string }) => i.conversationId === conv));
    const quietBefore = await botReplies(conv);
    await send(customer.token, conv, 'hours');
    await send(customer.token, conv, 'pricing');
    await settle();
    assert.ok((await botReplies(conv)) - quietBefore <= 1, 'at most the queue notice');

    // Staff actions: the customer cannot take over; the owner can; hand back resumes the bot.
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/take-over`, { token: customer.token })).status, 403);
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/take-over`, { token: outsider.token })).status, 404);
    const take = await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/take-over`, { token: owner.token });
    assert.deepEqual([take.status, take.body.data.mode, take.body.data.assignedTo.userId], [200, 'live', owner.id]);
    assert.ok(await ChatMessage.exists({ conversationId: conv, isSystem: true, text: /You're now chatting with/ }));
    const liveCount = await botReplies(conv);
    await send(customer.token, conv, 'pricing');
    await settle();
    assert.equal(await botReplies(conv), liveCount);
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/back-to-bot`, { token: customer.token })).status, 409); // an agent is on it
    const back = await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/hand-back`, { token: owner.token });
    assert.equal(back.body.data.mode, 'bot');
    await send(customer.token, conv, 'pricing');
    await waitFor(async () => (await botReplies(conv)) > liveCount);

    // User asks for a person via REST, then changes their mind.
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/request-human`, { token: customer.token })).body.data.mode, 'waiting');
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${conv}/back-to-bot`, { token: customer.token })).body.data.mode, 'bot');

    // 4. A group the bot was added to: answers only when @mentioned or on a trigger.
    const grp = (await api(h.baseUrl, 'POST', '/chat/conversations', { token: owner.token, body: { type: 'group', title: 'Bot group', publicName: `bot-group-${Date.now() % 100000}`, participantIds: [customer.id, outsider.id] } })).body.conversation._id as string;
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${botId}/bindings`, { token: owner.token, body: { conversationId: grp } })).status, 201);
    await send(customer.token, grp, 'good morning everyone');
    await settle();
    assert.equal(await botReplies(grp), 0);
    await send(customer.token, grp, '@Help what do you know');
    await waitFor(() => botReplies(grp));
    const afterMention = await botReplies(grp);
    await send(outsider.token, grp, 'how much is the pricing');
    await waitFor(async () => (await botReplies(grp)) > afterMention);

    const a = await api(h.baseUrl, 'GET', `/chatbots/${botId}/insights`, { token: owner.token });
    assert.equal(a.status, 200);
    assert.ok(a.body.data.analytics.runs >= 2);
  });
  test('fixes: rollback channel check, all-or-nothing billing, handoff-less menu, manager handoff queue, ownerId 400', async () => {
    const { Bot, BotBinding, BotSession } = await import('../src/modules/chatbot/models/bot.model.js');
    const { ChatMessage } = await import('../src/modules/chat/models/chat.model.js');
    const { UsageRecord } = await import('../src/modules/billing/billing.models.js');
    const settle = () => new Promise((r) => setTimeout(r, 500));

    // 12. Invalid ownerId → 400 (no silent fallback to the caller).
    assert.equal((await api(h.baseUrl, 'GET', '/chatbots?ownerId=not-an-id', { token: owner.token })).status, 400);

    // 2. Rollback re-checks channels: a 'draft' bot with a version cannot go live over the live bot.
    const second = (await api(h.baseUrl, 'POST', '/chatbots', { token: owner.token, body: { name: 'Second', template: 'faq' } })).body.data.bot.id as string;
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${botId}/pause`, { token: owner.token })).status, 200);
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${second}/publish`, { token: owner.token, body: {} })).status, 200);
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${second}/pause`, { token: owner.token })).status, 200);
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${botId}/resume`, { token: owner.token })).status, 200);
    await Bot.updateOne({ _id: second }, { $set: { status: 'draft' } });
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${second}/versions/1/rollback`, { token: owner.token, body: {} })).status, 409);
    assert.equal((await Bot.findById(second).lean())!.status, 'draft');

    // 3. Owner cannot pay → nothing sent, no session, no charge, no hand-over.
    const poor = await createAs(rootToken, 'bot_poor_owner');
    const payer = await createAs(rootToken, 'bot_poor_customer');
    assert.equal((await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: payer.id, amount: 2 * M, reference: `BOT-POOR-${payer.id}` } })).status, 201);
    const poorBot = (await api(h.baseUrl, 'POST', '/chatbots', { token: poor.token, body: { name: 'Poor', template: 'faq' } })).body.data.bot.id as string;
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${poorBot}/publish`, { token: poor.token, body: {} })).status, 200);
    const pc = (await api(h.baseUrl, 'POST', '/chat/conversations', { token: payer.token, body: { type: 'direct', participantIds: [poor.id] } })).body.conversation._id as string;
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${poorBot}/bindings`, { token: poor.token, body: { conversationId: pc } })).status, 201);
    for (const text of ['what are your opening hours', 'agent']) {
      assert.ok((await api(h.baseUrl, 'POST', `/chat/conversations/${pc}/messages`, { token: payer.token, body: { text } })).status < 300);
      await settle();
    }
    assert.equal(await ChatMessage.countDocuments({ conversationId: pc, contentType: 'bot' }), 0);
    assert.equal(await BotSession.countDocuments({ botId: poorBot }), 0);
    assert.equal(await UsageRecord.countDocuments({ serviceKey: 'chatbot', userId: poor.id }), 0);
    assert.equal((await BotBinding.findById(pc).lean())!.control, 'bot');

    // 5. fallback 'none' → no "Talk to a person" in the menu and "agent" does not hand over.
    const { runTurn } = await import('../src/modules/chatbot/engine/engine.js');
    const { buildTemplate } = await import('../src/modules/chatbot/bot.templates.js');
    const noHandoff = buildTemplate('faq');
    noHandoff.settings.fallback.mode = 'none';
    noHandoff.triggers = noHandoff.triggers.filter((t) => t.flowId !== 'agent'); // an authored handoff flow is the author's choice; test the built-in
    noHandoff.flows.forEach((f) => f.nodes.forEach((n) => { if (n.type === 'buttons') n.data.buttons = n.data.buttons.filter((b) => !/person/i.test(b.label)); }));
    const labels = (r: { outputs: { buttons?: { label: string }[] }[] }) => r.outputs.flatMap((o) => o.buttons ?? []).map((b) => b.label);
    const pricing = await runTurn(noHandoff, null, 'pricing', { ...ctx, inSession: true });
    assert.ok(labels(pricing).includes("That's all"));
    assert.equal(labels(pricing).includes('Talk to a person'), false);
    assert.notEqual((await runTurn(noHandoff, null, 'agent', { ...ctx, inSession: true })).outcome, 'handoff');

    // 8. A reseller sees (and may manage) its customers' waiting conversations; strangers don't.
    const rs = await createAs(rootToken, 'bot_q_reseller', 'reseller');
    const cust = await createAs(rs.token, 'bot_q_customer');
    const stranger = await createAs(rootToken, 'bot_q_stranger');
    const custBot = (await api(h.baseUrl, 'POST', '/chatbots', { token: cust.token, body: { name: 'Cust bot', template: 'faq' } })).body.data.bot.id as string;
    const convId = new (await import('mongoose')).default.Types.ObjectId().toHexString();
    await BotBinding.create({ _id: convId, botId: custBot, ownerId: cust.id, scope: 'dedicated', control: 'waiting', requestedAt: new Date(), since: new Date() });
    const rq = await api(h.baseUrl, 'GET', '/chatbots/handoffs?status=waiting', { token: rs.token });
    assert.equal(rq.status, 200, JSON.stringify(rq.body));
    const item = rq.body.data.items.find((i: { conversationId: string }) => i.conversationId === convId);
    assert.ok(item, 'reseller sees the customer conversation');
    assert.equal(item.canManage, true);
    const sq = await api(h.baseUrl, 'GET', '/chatbots/handoffs?status=waiting', { token: stranger.token });
    assert.equal(sq.body.data.items.some((i: { conversationId: string }) => i.conversationId === convId), false);
  });

  test('chat with a bot: idempotent dedicated conversation + welcome; agent picker; canManage', async () => {
    const created = await api(h.baseUrl, 'POST', '/chatbots', { token: rootToken, body: { name: 'Root help', template: 'faq' } });
    const rootBot = created.body.data.bot.id as string;
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${rootBot}/publish`, { token: rootToken, body: {} })).status, 200);
    const fan = await createAs(rootToken, 'bot_fan');
    const first = await api(h.baseUrl, 'POST', `/chatbots/${rootBot}/conversations`, { token: fan.token });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.data.created, true);
    const again = await api(h.baseUrl, 'POST', `/chatbots/${rootBot}/conversations`, { token: fan.token });
    assert.deepEqual([again.status, again.body.data.conversationId, again.body.data.created], [200, first.body.data.conversationId, false]);
    const { ChatMessage } = await import('../src/modules/chat/models/chat.model.js');
    const end = Date.now() + 5000;
    while (!(await ChatMessage.exists({ conversationId: first.body.data.conversationId, contentType: 'bot' })) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    assert.ok(await ChatMessage.exists({ conversationId: first.body.data.conversationId, contentType: 'bot' }), 'welcome sent');
    // A 'bot' conversation: the user is the only member (the owner's chat list stays clean); the user can chat normally.
    const { Conversation, ConversationParticipant } = await import('../src/modules/chat/models/chat.model.js');
    const cdoc = await Conversation.findById(first.body.data.conversationId).lean();
    assert.deepEqual([cdoc!.type, cdoc!.title, cdoc!.participantCount], ['bot', 'Root help', 1]);
    assert.deepEqual((await ConversationParticipant.find({ conversationId: first.body.data.conversationId }).lean()).map((p) => String(p.userId)), [fan.id]);
    assert.equal((await api(h.baseUrl, 'POST', '/billing/topups', { token: rootToken, body: { userId: fan.id, amount: 1 * M, reference: 'FAN-1' } })).status, 201);
    const botCount = await ChatMessage.countDocuments({ conversationId: first.body.data.conversationId, contentType: 'bot' });
    assert.ok((await api(h.baseUrl, 'POST', `/chat/conversations/${first.body.data.conversationId}/messages`, { token: fan.token, body: { text: 'pricing' } })).status < 300);
    const end2 = Date.now() + 5000;
    while ((await ChatMessage.countDocuments({ conversationId: first.body.data.conversationId, contentType: 'bot' })) <= botCount && Date.now() < end2) await new Promise((r) => setTimeout(r, 25));
    assert.ok((await ChatMessage.countDocuments({ conversationId: first.body.data.conversationId, contentType: 'bot' })) > botCount);
    // Take-over adds the agent; hand-back keeps them as a (muted) participant.
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${first.body.data.conversationId}/take-over`, { token: rootToken })).status, 200);
    assert.equal((await Conversation.findById(first.body.data.conversationId).lean())!.participantCount, 2);
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/conversations/${first.body.data.conversationId}/hand-back`, { token: rootToken })).status, 200);
    const rootPart = await ConversationParticipant.findOne({ conversationId: first.body.data.conversationId, userId: { $ne: fan.id } }).lean();
    assert.ok(rootPart?.mutedUntil && rootPart.mutedUntil > new Date('9000-01-01'));
    // Discoverable bots: in the caller's portal, live, in-app; searchable.
    const avail = await api(h.baseUrl, 'GET', '/chatbots/available', { token: fan.token });
    assert.ok(avail.body.data.items.some((b: { botId: string; ownerName: string }) => b.botId === rootBot && b.ownerName));
    assert.equal(avail.body.data.items.some((b: { botId: string }) => b.botId === botId), false);
    assert.equal((await api(h.baseUrl, 'GET', '/chatbots/available?q=zzzz', { token: fan.token })).body.data.items.length, 0);
    // A bot outside the caller's portal is invisible.
    assert.equal((await api(h.baseUrl, 'POST', `/chatbots/${botId}/conversations`, { token: fan.token })).status, 404);
    // canManage tells the UI what the caller may do.
    const mine = await api(h.baseUrl, 'GET', `/chatbots/conversations/${first.body.data.conversationId}/control`, { token: fan.token });
    assert.deepEqual([mine.body.data.mode, mine.body.data.canManage], ['bot', false]);
    const staff = await api(h.baseUrl, 'GET', `/chatbots/conversations/${first.body.data.conversationId}/control`, { token: rootToken });
    assert.equal(staff.body.data.canManage, true);
    // Agent picker: owner and staff; customers cannot use it.
    const agents = await api(h.baseUrl, 'GET', `/chatbots/${botId}/agents`, { token: owner.token });
    assert.ok(agents.body.data.items.some((a: { userId: string }) => a.userId === owner.id));
    assert.equal((await api(h.baseUrl, 'GET', `/chatbots/${botId}/agents`, { token: fan.token })).status, 404);
  });
});
