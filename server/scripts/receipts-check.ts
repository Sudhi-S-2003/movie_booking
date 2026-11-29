/**
 * Dev check: does the live "read" event reach the other side with tick data?
 *   tsx scripts/receipts-check.ts <ownerToken> <apiKey> <apiSecret>
 * Creates a guest-link chat, connects the owner's socket, sends from both
 * sides, marks reads over REST, and prints every receipts_update received.
 */
import { io } from 'socket.io-client';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5000';
const [ownerToken, key, secret] = process.argv.slice(2);
const j = async (r: Response) => ({ status: r.status, body: await r.json().catch(() => ({})) as any });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const created = await j(await fetch(`${BASE}/api/public/chat/conversation`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': key!, 'X-API-Secret': secret! },
  body: JSON.stringify({ name: 'Live Tester', email: 'live@example.com', externalId: `live-${Date.now()}-abcdefgh`, expiryMinutes: 30 }),
}));
const url = new URL(created.body.data.signedUrl);
const id = url.pathname.split('/').pop()!;
const signature = url.searchParams.get('signature')!;
const expiresAt = url.searchParams.get('expiresAt')!;
const sig = `signature=${signature}&expiresAt=${expiresAt}`;
const owner = { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' };

const join = (label: string, auth: Record<string, string>) => new Promise<ReturnType<typeof io>>((resolve) => {
  const s = io(`${BASE}/chat-messages`, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
  s.on('connect_error', (e) => console.log(label, 'connect_error', e.message, (e as any).data));
  s.on('receipts_update', (p) => console.log(`${label} got receipts_update:`, JSON.stringify(p)));
  s.on('connect', () => s.emit('join_conversation', id, (ack: unknown) => { console.log(label, 'joined', JSON.stringify(ack)); resolve(s); }));
});
const ownerSock = await join('OWNER', { token: ownerToken! });
const guestSock = await join('GUEST', { signature, expiresAt, conversationId: id });

// Guest sends; owner reads it → GUEST should receive receipts with ticks.
const g = await j(await fetch(`${BASE}/api/public/chat/conversation/${id}/messages?${sig}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contentType: 'text', text: 'guest says hi' }) }));
await sleep(300);
console.log('owner marks guest msg read:', (await j(await fetch(`${BASE}/api/chat/conversations/${id}/messages/read`, { method: 'POST', headers: owner, body: JSON.stringify({ messageIds: [g.body.message._id] }) }))).status);
await sleep(1500);

// Owner sends; guest reads it → OWNER should receive receipts with ticks.
const o = await j(await fetch(`${BASE}/api/chat/conversations/${id}/messages`, { method: 'POST', headers: owner, body: JSON.stringify({ contentType: 'text', text: 'owner replies' }) }));
await sleep(300);
console.log('guest marks owner msg read:', (await j(await fetch(`${BASE}/api/public/chat/conversation/${id}/messages/read?${sig}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageIds: [o.body.message._id] }) }))).status);
await sleep(1500);

ownerSock.close();
guestSock.close();
process.exit(0);
