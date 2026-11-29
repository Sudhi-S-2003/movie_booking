/**
 * Realtime smoke test against a RUNNING dev stack (API + Mongo + Redis):
 * two real sessions exercise every realtime feature end-to-end (socket auth,
 * rooms, presence, chat, support, logout disconnects). Complements the
 * in-process suite (test/platform.test.ts) by hitting the real deployment
 * shape (Redis adapter, seeded data). Documented in docs/chat/operations.md.
 *
 *   npx tsx scripts/rt-e2e.ts            (inside mb-dev-server, after seeding)
 *
 * Credentials (never printed), per seeded account:
 *   RT_E2E_PASSWORD_<USERNAME>   e.g. RT_E2E_PASSWORD_JOHN_MOVIE_FAN
 *   RT_E2E_PASSWORD              one password for all four accounts
 *   test-accounts.local          fallback: "<role> <username> <password>" lines
 *   SEED_USER_PASSWORD           final fallback (what the seed uses)
 * Refuses to run when NODE_ENV=production.
 */
import { existsSync, readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { io, type Socket } from 'socket.io-client';
import { env } from '../src/env.js';
import { createCaptchaToken } from '../src/modules/auth/captcha.js';

if (env.NODE_ENV === 'production') throw new Error('rt-e2e is a dev tool and refuses to run in production');

const BASE = `http://127.0.0.1:${env.PORT}`;
const accountsFile = new URL('../test-accounts.local', import.meta.url);
const accounts = existsSync(accountsFile) ? readFileSync(accountsFile, 'utf8') : '';
const pw = (u: string): string =>
  process.env[`RT_E2E_PASSWORD_${u.toUpperCase()}`] ||
  process.env.RT_E2E_PASSWORD ||
  accounts.split('\n').find((l) => l.includes(` ${u} `))?.trim().split(/\s+/).pop() ||
  env.SEED_USER_PASSWORD;

const results: [string, boolean, string?][] = [];
const check = (name: string, ok: boolean, info?: string) => { results.push([name, ok, info]); };

interface Sess { token: string; refreshToken: string; portal: string | undefined; id: string }
const login = async (username: string, portal?: string): Promise<Sess> => {
  const attempt = async (p?: string) => fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(p ? { 'x-reseller': p } : {}) },
    body: JSON.stringify({ identifier: username, password: pw(username), captchaText: 'DEVX', captchaToken: await createCaptchaToken('DEVX') }),
  }).then(async (r) => ({ status: r.status, body: await r.json() as any }));
  let r = await attempt(portal);
  let used = portal;
  if (r.status === 403 && r.body.code === 'WRONG_PORTAL') { used = r.body.details.resellerCode; r = await attempt(used); }
  if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.body)}`);
  return { token: r.body.token, refreshToken: r.body.refreshToken, portal: used, id: r.body.user?.id ?? r.body.user?._id };
};
const api = async (s: Sess | null, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(s ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.portal ? { 'x-reseller': s.portal } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : {} };
};

const sockets: Socket[] = [];
const connect = (ns: string, s: Sess | null, extra: Record<string, unknown> = {}) => new Promise<Socket>((resolve, reject) => {
  const sock = io(`${BASE}${ns}`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { ...(s ? { token: s.token, portal: s.portal } : {}), ...extra } });
  sockets.push(sock);
  sock.once('connect', () => resolve(sock));
  sock.once('connect_error', (e: any) => { sock.close(); reject(e); });
});
const ack = (s: Socket, ev: string, ...a: unknown[]) => new Promise<any>((r) => s.timeout(5000).emit(ev, ...a, (_e: unknown, res: unknown) => r(res)));
const waitFor = <T = any>(s: Socket, ev: string, pred: (p: T) => boolean = () => true, ms = 3000) => new Promise<T | null>((resolve) => {
  const fn = (p: T) => { if (pred(p)) { s.off(ev, fn); clearTimeout(t); resolve(p); } };
  const t = setTimeout(() => { s.off(ev, fn); resolve(null); }, ms);
  s.on(ev, fn);
});
const none = async (s: Socket, ev: string, pred: (p: any) => boolean = () => true, ms = 800) => (await waitFor(s, ev, pred, ms)) === null;

await mongoose.connect(env.MONGODB_URI);
try {
  const A = await login('john_movie_fan', 'demo');
  const B = await login('jane_critic', 'demo');
  const staff = await login('admin_elite');
  const owner = await login('grand_owner');
  const me = async (s: Sess) => (await api(s, 'GET', '/account/me')).body.data.id as string;
  A.id = await me(A); B.id = await me(B);

  // ── Security ──
  for (const ns of ['/chat-list', '/notification-push', '/presence', '/support-list']) {
    const e = await connect(ns, null).then(() => null, (err) => err);
    check(`security: anonymous ${ns} refused`, e?.data?.code === 'UNAUTHORIZED');
  }
  const wp = await connect('/chat-list', { ...A, portal: 'no-such-portal' }).then(() => null, (err) => err);
  check('security: wrong portal refused', wp?.data?.code === 'WRONG_PORTAL', wp?.message);

  // ── Chat ──
  const { User } = await import('../src/models/user.model.js');
  const mike = String((await User.findOne({ username: 'mike_cpt' }).select('_id').lean())!._id);
  const conv = await api(A, 'POST', '/chat/conversations', { type: 'group', title: 'RT e2e', publicName: `rte2e-${Date.now() % 1e6}`, participantIds: [B.id, mike] });
  const convId = conv.body.conversation?._id as string;
  check('chat: conversation created', conv.status === 201, JSON.stringify(conv.body).slice(0, 200));
  const aMsg = await connect('/chat-messages', A);
  const bMsg = await connect('/chat-messages', B);
  const bList = await connect('/chat-list', B);
  await new Promise((r) => setTimeout(r, 300)); // list rooms are joined async on connect
  check('chat: A joins room', (await ack(aMsg, 'join_conversation', convId))?.ok === true);
  check('chat: B joins room', (await ack(bMsg, 'join_conversation', convId))?.ok === true);
  const staffMsg = await connect('/chat-messages', owner);
  check('chat: non-member join refused', (await ack(staffMsg, 'join_conversation', convId))?.code === 'FORBIDDEN');

  let gotMsg = waitFor(bMsg, 'new_message', (m: any) => m.text === 'hello B');
  const gotPreview = waitFor(bList, 'conversation_updated', (p: any) => p.conversationId === convId);
  const gotUnread = waitFor(bList, 'unread_changed', (p: any) => p.conversationId === convId);
  const sent = await api(A, 'POST', `/chat/conversations/${convId}/messages`, { text: 'hello B' });
  const msgId = sent.body.message?._id as string;
  check('chat: B receives new_message', !!(await gotMsg));
  check('chat: B list preview updates', !!(await gotPreview));
  check('chat: B unread badge updates', !!(await gotUnread));

  const typing = waitFor(bMsg, 'user_typing', (p: any) => p.conversationId === convId && p.userId === A.id);
  aMsg.emit('typing', { conversationId: convId });
  check('chat: typing shows (server identity)', !!(await typing));
  const stop = waitFor(bMsg, 'user_stop_typing', (p: any) => p.userId === A.id);
  aMsg.emit('stop_typing', { conversationId: convId });
  check('chat: typing hides', !!(await stop));

  const receipt = waitFor(aMsg, 'receipts_update', (p: any) => p.conversationId === convId);
  await api(B, 'POST', `/chat/conversations/${convId}/messages/read`, { messageIds: [msgId] });
  const rc: any = await receipt;
  check('chat: read receipt reaches A', !!rc);
  check('chat: receipt carries live ticks (readCount/readByAll)', !!rc?.ticks?.[msgId] && typeof rc.ticks[msgId].readCount === 'number', JSON.stringify(rc?.ticks));

  const deleted = waitFor(bMsg, 'message_deleted', (p: any) => p.messageId === msgId);
  await api(A, 'DELETE', `/chat/conversations/${convId}/messages/${msgId}`);
  check('chat: delete propagates', !!(await deleted));

  // forward: into a second conversation B is in
  const conv2 = await api(A, 'POST', '/chat/conversations', { type: 'group', title: 'RT e2e 2', publicName: `rte2f-${Date.now() % 1e6}`, participantIds: [B.id] });
  const conv2Id = conv2.body.conversation?._id as string;
  check('chat: B joins 2nd room', (await ack(bMsg, 'join_conversation', conv2Id))?.ok === true);
  const src = await api(A, 'POST', `/chat/conversations/${convId}/messages`, { text: 'fwd me' });
  const fwdArrive = waitFor(bMsg, 'new_message', (m: any) => String(m.conversationId) === conv2Id);
  const fwd = await api(A, 'POST', `/chat/messages/${src.body.message._id}/forward`, { conversationIds: [conv2Id] });
  check('chat: forward arrives', fwd.status === 201 && !!(await fwdArrive), String(fwd.status));

  // remove member: B stops receiving
  const rm = await api(A, 'DELETE', `/chat/conversations/${convId}/participants/${B.id}`);
  await new Promise((r) => setTimeout(r, 300));
  const leak = none(bMsg, 'new_message', (m: any) => String(m.conversationId) === convId);
  const leakList = none(bList, 'conversation_updated', (p: any) => p.conversationId === convId);
  const ar = await api(A, 'POST', `/chat/conversations/${convId}/messages`, { text: 'after removal' }); 
  check('chat: removed member stops receiving (thread)', rm.status < 300 && (await leak), String(rm.status));
  check('chat: removed member stops receiving (list)', await leakList);
  // add back: list room rejoined
  const add = await api(A, 'POST', `/chat/conversations/${convId}/participants`, { participantIds: [B.id], userIds: [B.id] });
  await new Promise((r) => setTimeout(r, 300));
  const back = waitFor(bList, 'conversation_updated', (p: any) => p.conversationId === convId);
  const wb = await api(A, 'POST', `/chat/conversations/${convId}/messages`, { text: 'welcome back' }); 
  check('chat: re-added member gets list activity', add.status < 300 && !!(await back), JSON.stringify(add.body.added));

  // ── Support ──
  const staffList = await connect('/support-list', staff);
  const aList = await connect('/support-list', A);
  const created = waitFor(staffList, 'issue_updated');
  const iss = await api(A, 'POST', '/issues', { category: 'general', title: 'RT e2e ticket', description: 'realtime check please', priority: 'LOW' });
  const issueId = iss.body.issue?._id as string;
  check('support: new ticket reaches staff list', iss.status === 201 && !!(await created), JSON.stringify(iss.body).slice(0,200));
  const aSup = await connect('/support-messages', A);
  const sSup = await connect('/support-messages', staff);
  const bSup = await connect('/support-messages', B);
  check('support: owner joins', (await ack(aSup, 'join_issue', issueId))?.ok === true);
  check('support: staff joins', (await ack(sSup, 'join_issue', issueId))?.ok === true);
  check('support: other user refused', (await ack(bSup, 'join_issue', issueId))?.code === 'FORBIDDEN');
  let rep = waitFor(sSup, 'new_reply');
  const staffBadge = waitFor(staffList, 'unread_changed', (p: any) => p.issueId === issueId);
  await api(A, 'POST', `/issues/${issueId}/replies`, { text: 'user reply' });
  check('support: user → staff reply live', !!(await rep));
  check('support: staff badge updates', !!(await staffBadge));
  rep = waitFor(aSup, 'new_reply');
  const ownerBadge = waitFor(aList, 'unread_changed', (p: any) => p.issueId === issueId);
  await api(staff, 'POST', `/issues/${issueId}/replies`, { text: 'staff reply' });
  check('support: staff → user reply live', !!(await rep));
  check('support: owner badge updates', !!(await ownerBadge));
  for (const st of ['RESOLVED', 'OPEN', 'CLOSED']) {
    const hdr = waitFor(aSup, 'status_changed', (p: any) => p.status === st);
    const row = waitFor(aList, 'issue_updated', (p: any) => p.issueId === issueId && p.status === st);
    const srow = waitFor(staffList, 'issue_updated', (p: any) => p.issueId === issueId && p.status === st);
    const r = await api(staff, 'PATCH', `/issues/${issueId}/status`, { status: st });
    check(`support: status ${st} live (header, owner list, staff list)`, r.status === 200 && !!(await hdr) && !!(await row) && !!(await srow), String(r.status));
  }

  // ── Seats ──
  const { Showtime } = await import('../src/modules/movies/models/showtime.model.js');
  const { Theatre } = await import('../src/modules/movies/models/theatre.model.js');
  const { SeatReservation } = await import('../src/modules/movies/models/seatReservation.model.js');
  const theatres = await Theatre.find({ ownerId: owner.id ?? undefined }).select('_id').lean();
  const ownerId = await me(owner);
  const ownTheatres = (await Theatre.find({ ownerId }).select('_id').lean()).map((t) => t._id);
  void theatres;
  const show = await Showtime.findOne({ theatreId: { $in: ownTheatres }, startTime: { $gt: new Date() } }).lean();
  if (!show) {
    check('seats: found an upcoming showtime of grand_owner', false);
  } else {
    const sid = String(show._id);
    const taken = new Set((await SeatReservation.find({ showtimeId: show._id }).select('seatId').lean()).map((r) => r.seatId));
    const details = await api(null, 'GET', `/booking/showtime/${sid}`);
    const layout = details.body.showtime?.screenId?.layout ?? [];
    const free: string[] = [];
    for (const row of layout) for (const c of row.columns ?? []) if (c.type === 'seat' && !taken.has(`${row.name}-${c.name}`)) free.push(`${row.name}-${c.name}`);
    const viewer = await connect('/booking', null); // anonymous public viewer
    const aBook = await connect('/booking', A);
    check('seats: anonymous viewer joins', (await ack(viewer, 'join_showtime', sid))?.ok === true);
    await ack(aBook, 'join_showtime', sid);
    const spoof = none(viewer, 'seat_locked', (p: any) => p.seatId === 'Z-99');
    aBook.emit('lock_seat', { showtimeId: sid, seatId: 'Z-99' });
    check('seats: client spoof ignored', await spoof);
    const seat = free[0]!;
    const locked = waitFor(viewer, 'seat_locked', (p: any) => p.seatId === seat);
    const lk = await api(A, 'POST', '/booking/lock', { showtimeId: sid, seatIds: [seat] });
    check('seats: REST hold appears live', lk.status === 201 && !!(await locked), `${lk.status} ${JSON.stringify(lk.body).slice(0, 120)}`);
    const rel = waitFor(viewer, 'seat_released', (p: any) => p.seatId === seat);
    await api(A, 'POST', '/booking/unlock', { showtimeId: sid, seatIds: [seat] });
    check('seats: REST release appears live', !!(await rel));
    const seat2 = free[1]!;
    const sold = waitFor(viewer, 'seat_booked', (p: any) => p.seatId === seat2);
    const cs = await api(owner, 'POST', `/movie-ops/showtimes/${sid}/counter-sales`, { seatIds: [seat2], paymentMethod: 'cash' });
    check('seats: counter sale appears sold live', cs.status < 300 && !!(await sold), `${cs.status} ${JSON.stringify(cs.body).slice(0, 120)}`);
    if (cs.body?.data?.transactionId ?? cs.body?.transactionId) {
      await api(owner, 'DELETE', `/movie-ops/counter-sales/${cs.body?.data?.transactionId ?? cs.body?.transactionId}`);
    }
  }

  // ── Notifications: only the target user, all their tabs ──
  const A2 = await login('john_movie_fan', 'demo');
  const nA1 = await connect('/notification-push', A);
  const nA2 = await connect('/notification-push', A2);
  const nB = await connect('/notification-push', B);
  const A3 = await login('john_movie_fan', 'demo');
  const t1 = waitFor(nA1, 'notification_received');
  const t2 = waitFor(nA2, 'notification_received');
  const leakB = none(nB, 'notification_received', () => true, 1500);
  await api(A3, 'POST', '/auth/logout'); // "Session Terminated" goes to john only
  check('notifications: target user tab 1', !!(await t1));
  check('notifications: target user tab 2', !!(await t2));
  check('notifications: other user does not receive', await leakB);

  // ── Revocation ──
  const kicked = waitFor(nA2, 'disconnect', () => true, 3000);
  await api(A2, 'POST', '/auth/logout');
  check('security: logout disconnects that session’s sockets', (await kicked) === 'io server disconnect' as any);
  check('security: other session unaffected', nA1.connected);

  // ── Flood ──
  let typingCount = 0;
  bMsg.on('user_typing', () => { typingCount++; });
  await ack(aMsg, 'join_conversation', conv2Id);
  for (let i = 0; i < 50; i++) aMsg.emit('typing', { conversationId: conv2Id });
  await new Promise((r) => setTimeout(r, 800));
  check('security: typing flood rate limited', typingCount > 0 && typingCount <= 6, String(typingCount));
} catch (err) {
  check('script error', false, String((err as Error)?.stack ?? err));
} finally {
  sockets.forEach((s) => s.close());
  await mongoose.disconnect();
  for (const [n, ok, info] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && info ? `  — ${info}` : ''}`);
  process.exit(0);
}
