# Outbound Webhooks (for integrators)

Register an HTTPS endpoint and receive signed JSON `POST`s when chat or support events happen. The endpoint management API is documented in [rest-api.md §9](./rest-api.md#9-webhook-endpoints-apiwebhooksendpoints-bearer-successdata).

Sources: `server/src/modules/webhooks/*`.

## Events

| Event | Fired when | Scope |
|---|---|---|
| `message.created` | A chat message is sent through the normal send path: user, guest or each forward target | conversation |
| `conversation.created` | A **new** direct or group conversation is created via `POST /api/chat/conversations` | conversation |
| `member.added` | A user is added to a conversation. Fired once per user. Not fired for the initial members of a new conversation (`silent`) | conversation |
| `member.removed` | A member leaves or is removed | conversation |
| `ticket.created` | A support ticket is opened | ticket |
| `ticket.replied` | A reply is added to a ticket | ticket |
| `ticket.status_changed` | The status changes, either through `PATCH /status` or implicitly when a reply sets `IN_PROGRESS` | ticket |
| `webhook.test` | You click "send test". This event cannot be subscribed to | — |

**Not covered (from code):**
- Longtext messages do not emit `message.created`.
- `api` conversations created through the API key route do not emit `conversation.created`.
- Message deletion emits nothing.

### Envelope

Every body is produced by `buildEventBody`:

```json
{ "id": "3f0c2a1e-6c8b-4b55-9d0e-1f2a3b4c5d6e", "type": "message.created",
  "createdAt": "2026-11-27T09:00:00.123Z", "data": { } }
```

### `data` per event (exact keys from the publishers)

```json
// message.created  (chatAction.service.ts)
{ "conversationId": "674a...", "conversationType": "group",
  "message": { "_id": "674c...", "senderId": "674b...", "senderName": "Asha",
    "contentType": "text", "text": "hello", "createdAt": "2026-11-27T09:00:00.000Z", "forwarded": false } }
```
`senderId` is `null` for signed-link guests.

```json
// conversation.created — direct  (chat.controller.ts)
{ "conversationId": "674a...", "type": "direct", "createdBy": "674b...", "memberIds": ["674b...", "674d..."] }

// conversation.created — group
{ "conversationId": "674a...", "type": "group", "title": "Crew", "createdBy": "674b...", "memberCount": 3 }

// member.added  (conversationParticipants.service.ts)
{ "conversationId": "674a...", "userId": "674e...", "addedBy": "674b..." }

// member.removed
{ "conversationId": "674a...", "userId": "674e...", "removedBy": "674b...", "newOwnerId": null }

// ticket.created  (support.controller.ts)
{ "ticketId": "6751...", "title": "Refund", "category": "billing", "priority": "MEDIUM",
  "status": "OPEN", "isGuest": false, "userId": "674b..." }

// ticket.replied
{ "ticketId": "6751...",
  "message": { "_id": "6752...", "senderId": "674b...", "senderName": "Asha", "senderRole": "User",
    "text": "Any update?", "createdAt": "2026-11-27T09:00:00.000Z" } }

// ticket.status_changed
{ "ticketId": "6751...", "from": "OPEN", "to": "IN_PROGRESS" }

// webhook.test
{ "message": "This is a test event.", "endpointId": "6750..." }
```

The two `conversation.created` variants carry different keys (`memberIds` vs `title` + `memberCount`).

## Request headers

| Header | Value |
|---|---|
| `content-type` | `application/json` |
| `user-agent` | `Webhooks/1.0` |
| `X-Webhook-Id` | The event id (UUID). It stays the same across retries and redeliveries. **Deduplicate on it.** |
| `X-Webhook-Event` | The event name |
| `X-Webhook-Timestamp` | Unix **seconds** at the time of this attempt |
| `X-Webhook-Signature` | `sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>` |

## Verifying signatures

1. Read the **raw** body bytes before any JSON parsing.
2. Recompute the HMAC over `${timestamp}.${body}` using your `whsec_…` secret.
3. Compare in constant time.
4. Reject timestamps more than 300 s from now. 300 s is the tolerance used by the reference verifier, `verifySignature`.

### Node.js (Express)

```js
import crypto from 'node:crypto';
import express from 'express';

const SECRET = process.env.WEBHOOK_SECRET; // whsec_...
const seen = new Set(); // use a durable store in production

const app = express();
app.post('/webhooks/chat', express.raw({ type: 'application/json' }), (req, res) => {
  const ts = req.get('X-Webhook-Timestamp');
  const sig = (req.get('X-Webhook-Signature') || '').replace(/^sha256=/, '');
  const body = req.body.toString('utf8');

  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.sendStatus(400);
  const expected = crypto.createHmac('sha256', SECRET).update(`${ts}.${body}`, 'utf8').digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(sig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.sendStatus(401);

  const id = req.get('X-Webhook-Id');
  if (seen.has(id)) return res.sendStatus(200); // duplicate
  seen.add(id);

  const event = JSON.parse(body);
  // handle event.type / event.data asynchronously …
  res.sendStatus(200); // respond within 10 s
});
```

### Python (Flask)

```python
import hmac, hashlib, time, os
from flask import Flask, request, abort

SECRET = os.environ["WEBHOOK_SECRET"].encode()
app = Flask(__name__)

@app.post("/webhooks/chat")
def chat_webhook():
    ts = request.headers.get("X-Webhook-Timestamp", "")
    sig = request.headers.get("X-Webhook-Signature", "").removeprefix("sha256=")
    body = request.get_data()  # raw bytes
    if not ts.isdigit() or abs(time.time() - int(ts)) > 300:
        abort(400)
    expected = hmac.new(SECRET, f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, sig):
        abort(401)
    event = request.get_json()
    # dedupe on request.headers["X-Webhook-Id"], then process
    return "", 200
```

## Delivery, retries and backoff

- Any **2xx** response counts as success. Every other outcome counts as a failure: non-2xx, network error, timeout and **3xx** (redirects are not followed).
- Timeout is 10 s. The first 1 KB of the response body is stored.
- Up to **6 attempts**, with exponential backoff starting at 10 s: retries come after about 10 s, 20 s, 40 s, 80 s and 160 s. Delivery statuses: `pending`, then `retrying`, then `success` or `failed`.
- With Redis, a BullMQ queue `webhook-deliveries` handles delivery in the **worker** process. Without Redis, the first attempt runs inline and the retry schedule is persisted on the delivery (`nextAttemptAt`); the outbox dispatcher sweep (API process and worker, every 5 s) runs due retries, so a restart does not lose them. Under `NODE_ENV=test` nothing is sent.
- Every attempt checks the URL again: it must be https on the default port and resolve to a public address (SSRF guard `assertPublicUrl`). Registration rejects `localhost`, `*.local`, `*.internal`, `*.localhost`, private IPs and URLs that contain credentials.
- If the endpoint is deleted or disabled before an attempt, the delivery is marked `failed` without sending.

## Idempotency and ordering

- Each event fans out to at most one delivery per endpoint (unique `{endpointId, eventId}`).
- Retries and redeliveries resend **the same body bytes** with the same `X-Webhook-Id`, but with a new timestamp and signature.
- Events go through a **transactional outbox** (`OutboxEvent`): message events are written in the same transaction as the message; other events right after their write. The outbox row id is the event id (`X-Webhook-Id`); re-dispatching never creates a second delivery per endpoint. Delivery order is **not guaranteed**: retries and parallel jobs can reorder events. Use `createdAt` and resource state to resolve ordering.
- A crash after commit no longer loses message events: the dispatcher sweep publishes pending outbox rows. Receivers should still dedupe on `X-Webhook-Id` (at-least-once delivery).

## Auto-disable

When a delivery fails its **final** attempt, the endpoint's `consecutiveFailures` counter increases by one. Any success resets the counter to 0. When it reaches `WEBHOOK_MAX_CONSECUTIVE_FAILURES` (default 15), the endpoint is set to `active:false` with `disabledReason: "Disabled after N consecutive failed deliveries"`. To re-enable it, send `PATCH {active:true}`. That also clears the counter.

## Test, redeliver and the delivery log

- `POST /api/webhooks/endpoints/:id/test` sends a `webhook.test` event. The response is 202 `{deliveryId}`.
- `POST /api/webhooks/endpoints/:id/deliveries/:deliveryId/redeliver` resets the delivery to `pending` and enqueues it again. It returns 409 if the endpoint is disabled.
- `GET /api/webhooks/endpoints/:id/deliveries` returns a paginated log, newest first. It does not include the payload. Rows are kept for 30 days.

## Scoping: who receives what

Each endpoint receives only events about resources its **owner account** can access (`webhook.scope.ts`). The owner must be `ACTIVE`, and one of these must hold:

| Scope | Allowed if the owner… |
|---|---|
| conversation | is a member (`ConversationParticipant`), **or** is a reseller whose subtree contains the conversation's creator |
| ticket | opened the ticket, **or** has `support.manage` (support staff), **or** is a reseller whose subtree contains the ticket's opener |

Guest tickets (no `userId`) reach only support staff.

## Secrets

- Format: `whsec_<32 random bytes, base64url>`. Shown once on create and on rotate. Afterwards only `secretHint` (`…last4`) is shown.
- Stored encrypted with AES-256-GCM under the dedicated `WEBHOOK_SECRET_KEY` (required in production). Each ciphertext records the key id (`k1:<keyId>:…`), so the key can be rotated: put the old value in `WEBHOOK_SECRET_KEY_PREVIOUS` (decrypt-only) and set a new key — see operations.md.
- Rotation takes effect immediately. The code has no overlap window with the old secret.
- Limit: 20 endpoints per account.
