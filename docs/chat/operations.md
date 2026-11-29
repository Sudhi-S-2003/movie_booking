# Operations

## Configuration (`server/src/env.ts`)

Values are validated with zod at startup, and an invalid value makes the process exit. Blank or quoted values are treated as unset.

| Var | Default | Used by chat/support for |
|---|---|---|
| `MONGODB_URI` | `mongodb://localhost:27017/saas-platform` | Everything. **It must be a replica set**: sends, member changes, invite accepts and the webhook outbox use transactions (`withTransaction`) |
| `REDIS_URL` | `redis://localhost:6379` | BullMQ webhook queue and the Socket.io Redis adapter |
| `JWT_SECRET` | dev placeholder | Access tokens. In production it must be at least 32 chars. Also the fallback for `SIGNING_SECRET` |
| `SIGNING_SECRET` | unset (derived from `JWT_SECRET`) | HMAC for signed guest chat links (incl. `linkVersion`), the derived chat `guestId`, and support guest tokens. In production at least 32 chars when set. **Rotating it invalidates every signed chat link and support guest token, and changes every derived guestId of conversations that don't have one stored yet.** There is no key-id / previous-key support for these yet (documented risk; not changed). Prefer revoking a single conversation's links with `POST /api/chat/conversations/:id/revoke-guest-link` |
| `WEBHOOK_SECRET_KEY` | dev-only constant outside production; **required (≥32 chars) in production** | Encrypts outgoing-webhook signing secrets at rest (AES-256-GCM). Each stored secret carries the key id (`k1:<keyId>:…`) |
| `WEBHOOK_SECRET_KEY_PREVIOUS` | unset | Decrypt-only key during rotation |
| `JWT_EXPIRES_IN` | `15m` | Access token lifetime |
| `FRONTEND_URL` | `http://localhost:5173` | Base of the `signedUrl` returned by the chat API |
| `CORS_EXTRA_ORIGINS` | `''` | HTTP and Socket.io CORS |
| `CHAT_MAX_GROUP_MEMBERS` | `5000` (min 2) | Hard cap per group. Per-group `settings.maxMembers` can only lower it |
| `WEBHOOK_MAX_CONSECUTIVE_FAILURES` | `15` (min 1) | Auto-disable threshold for webhooks |
| `TRUST_PROXY_HOPS` | `0` | Client IP for rate limits |
| `NODE_ENV` | `development` | `test` skips webhook HTTP delivery and the Redis adapter |
| `SOCKET_REDIS` (not in env.ts; read from `process.env`) | — | `off` disables the Socket.io Redis adapter |

### Rotating the webhook secret key

1. Set `WEBHOOK_SECRET_KEY_PREVIOUS` to the current value and `WEBHOOK_SECRET_KEY` to a new random value (≥32 chars); deploy API and worker.
2. Existing secrets keep decrypting with the previous key (matched by key id); secrets created or rotated from now on use the new key.
3. Once every endpoint's secret has been rotated (`POST /api/webhooks/endpoints/:id/rotate-secret`) or recreated, remove `WEBHOOK_SECRET_KEY_PREVIOUS`. A secret whose key id matches neither key fails to decrypt and its deliveries fail.

## Data reset

There is no legacy-data compatibility code: no startup backfill, no migration scripts for the old embedded `participants` array or `MessageRead` collection. Environments start from a truncated, freshly seeded database (`npm run seed`, or the staging reset).

## Processes

| Process | Command | Role |
|---|---|---|
| API | `npm run dev` (tsx watch) / `npm start` (`dist/server.js`) | REST and Socket.io. Also runs the **webhook outbox dispatcher** in-process (fallback when no worker runs) |
| Worker | `npm run worker:dev` / `npm run worker` (`dist/worker.js`) | Notification worker, webhook delivery worker (BullMQ queue `webhook-deliveries`), webhook outbox dispatcher, hourly postpaid billing run |

**Webhook pipeline.** Domain change → `OutboxEvent` (same transaction for message sends incl. longtext; immediately after the write elsewhere) → dispatched right after commit, and swept every 5 s by the dispatcher (`webhook.dispatcher.ts`) → one `WebhookDelivery` per subscribed endpoint (unique per endpoint + event id, so re-dispatch is idempotent) → BullMQ job when Redis is up, otherwise an inline attempt whose retry schedule is stored on the delivery (`nextAttemptAt`) and picked up by the same sweep, so restarts never lose events or retries. Concurrent dispatchers (several API nodes + worker) are safe: rows are claimed with a lease.

Run at least one worker wherever Redis is configured; queued deliveries wait in Redis until a worker consumes them.

## Scaling

- **API nodes:** Socket.io uses `@socket.io/redis-adapter`, so room emits, `socketsJoin`/`socketsLeave` and revocation `disconnectSockets` work across nodes. If the adapter fails to connect, the node runs **single-node** (logged at warn level), and multi-node fan-out silently breaks. Watch for `Socket.io Redis adapter unavailable` in the logs. Revoking a guest link disconnects guest sockets on the handling node only; other nodes' guests are refused on their next join / reconnect.
- Sticky sessions are needed if HTTP long-polling is allowed in multi-node deployments.
- **Webhook throughput:** worker concurrency 20 (`workers/webhook.worker.ts`). The queue keeps 1000 completed and 5000 failed jobs.
- **Large groups:** list fan-out costs O(1) per message. Membership, the roster and message info are index-backed and paginated.
- **Rate limits:** HTTP `/api` allows 300 requests per minute per IP; support create 20 per 10 minutes per IP; sockets 30 connections per minute per IP and a packet budget of 60 burst at 20/s. Counters are stored in MongoDB; the limiter fails open.

## Monitoring & logging

| Log | Meaning |
|---|---|
| `[webhooks] failed to record <event>` | The outbox insert itself failed (non-transactional publish path) — the event is lost |
| `[webhooks] outbox <id> (<event>) fan-out failed (attempt N)` | Endpoint resolution / delivery insert failed; retried with backoff (max 10 attempts, then `status:'failed'`) |
| `[webhooks] enqueue failed, delivering inline` | Redis enqueue timed out (3 s). Inline fallback is used |
| `[webhooks] endpoint <id> auto-disabled after N failures` | Auto-disable fired |
| `[socket redis] …` / `Socket.io Redis adapter unavailable` | Adapter problems |
| `[error] METHOD URL:` | An unexpected 500 (`sendError`) |
| `Chatbot trigger error:` | The chatbot hook after a send failed |

Data to watch: `outboxevents` with `status:'pending'` and an old `nextAttemptAt`, or `status:'failed'`; `webhookdeliveries` with `status:'failed'`; `webhookendpoints` with `active:false`; the BullMQ `webhook-deliveries` queue size.

## Known limits & risks

1. `SIGNING_SECRET` has no key-id / rotation support (signed chat links, support guest tokens, derived guest ids). Rotating it invalidates all of them at once.
2. Publishing outside a transaction (`publishWebhookEvent`, e.g. conversation/member/ticket events) writes the outbox row right after the domain write; a crash in between loses that one event. Message sends are fully transactional.
3. Chat signed links have no read/write scope.

## Testing

The server tests use `node:test` via tsx (`npm test`). `server/test/platform.test.ts` covers this area (helpers in `test/helpers.ts`), including the "chat + support hardening" suite. Tests need a MongoDB replica set at `TEST_MONGO_URL`:

```bash
cd server && MSYS_NO_PATHCONV=1 docker run --rm --network mbtest \
  -v "$(pwd -W):/app" -v mb_server_nm:/app/node_modules -w /app \
  -e TEST_MONGO_URL="mongodb://mb-test-mongo:27017" node:24-slim npm test
```

- `pwd -W` and `MSYS_NO_PATHCONV=1` are for Git Bash on Windows; on Linux/macOS use `$(pwd)`.
- Under `NODE_ENV=test`, webhooks are not sent over HTTP (delivery rows stay `pending`) and Socket.io emits are no-ops.
- Type check: `npm run typecheck`.

### Realtime smoke test (`server/scripts/rt-e2e.ts`)

A dev tool, not part of `npm test`: it logs two real sessions into a **running** dev stack (API + Mongo + Redis, seeded data) and exercises every realtime feature (socket auth, rooms, presence, chat, support, logout disconnects), printing `PASS`/`FAIL` per check. It complements the in-process suite by covering the real deployment shape (Redis adapter, seeded accounts).

```bash
docker exec -it mb-dev-server npx tsx scripts/rt-e2e.ts
```

Credentials for the seeded accounts (`john_movie_fan`, `jane_critic`, `admin_elite`, `grand_owner`) are resolved in order: `RT_E2E_PASSWORD_<USERNAME>` (e.g. `RT_E2E_PASSWORD_JOHN_MOVIE_FAN`), `RT_E2E_PASSWORD`, a git-ignored `server/test-accounts.local` file (`<role> <username> <password>` per line), then `SEED_USER_PASSWORD`. Passwords are never printed. The script refuses to run with `NODE_ENV=production`.
