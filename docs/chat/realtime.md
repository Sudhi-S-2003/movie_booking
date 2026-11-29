# Realtime (Socket.io)

This page reflects the code after the socket refactor.

Server sources:
- `server/src/socket/{events,index,socketAuth.middleware,guards}.ts`
- `server/src/modules/*/socket/*.channel.ts`
- `server/src/modules/chat/services/chatFanout.service.ts`

Client sources: `client/src/services/socket/*`.

## Architecture

- One Socket.io server with **one namespace per feature**. The default namespace `/` refuses every connection (`"Use a feature namespace"`).
- The client multiplexes all namespaces over **one engine.io connection** (a shared `Manager`).
- REST is the source of truth. Sockets carry notifications about writes that have already been committed. Every server emit is best-effort: before the socket server starts (in tests and in the worker), the namespace accessors return an inert proxy whose emits do nothing.
- `server/src/socket/events.ts` is the contract. `client/src/services/socket/events.ts` mirrors it by hand; **keep the two files in sync**.

### Server options (`initSocket`)

| Option | Value |
|---|---|
| CORS | `allowedOrigins` (same list as HTTP), methods GET/POST, credentials |
| `maxHttpBufferSize` | 64 KB |
| `pingInterval` / `pingTimeout` | 25 s / 20 s |
| `connectTimeout` | 15 s |
| Adapter | `@socket.io/redis-adapter` on `REDIS_URL` (pub/sub through ioredis, `connectTimeout` 3 s). Skipped when `NODE_ENV=test` or `SOCKET_REDIS=off`. If Redis fails, the server runs single-node and logs a warning |

Each namespace runs this middleware pipeline in order:
1. `globalSocketRateLimiter`: 30 connections per 60 s per IP.
2. `authenticateHandshake(NS_ACCESS[name])`.
3. On connection: `installSocketBudget` and auto-join of `user:<id>` and `session:<id>`.
4. The feature's `register*Handlers`.

## Namespaces and access

| Namespace | Access | Channel file | Client service |
|---|---|---|---|
| `/chat-messages` | `guestable` (user, or guest with a signed chat link) | `modules/chat/socket/chatMessages.channel.ts` | `chat/messages.socket.ts` |
| `/chat-list` | `user` | `modules/chat/socket/chatList.channel.ts` | `chat/list.socket.ts` |
| `/support-messages` | `guestable` (user, or guest support tokens) | `modules/support/socket/supportMessages.channel.ts` | `support/messages.socket.ts` |
| `/support-list` | `user` | `modules/support/socket/supportList.channel.ts` | `support/list.socket.ts` |
| `/booking` | `public` | `modules/movies/socket/booking.channel.ts` | `booking.socket.ts` |
| `/hashtag` | `public` | `modules/social/socket/hashtag.channel.ts` | `hashtag.socket.ts` |
| `/notification-push` | `user` | `modules/notifications/socket/notificationPush.channel.ts` | `notification.socket.ts` |
| `/presence` | `user` | `modules/notifications/socket/presence.channel.ts` | — |

Access levels:
- `user`: requires a JWT and a live session.
- `guestable`: a user, **or** a scoped guest credential.
- `public`: anyone. A valid token still attaches the user.

## Rooms (`rooms` in events.ts; never build room strings inline)

| Helper | Room | Joined by |
|---|---|---|
| `rooms.user(id)` | `user:<id>` | Auto-joined on every namespace (signed-in sockets) |
| `rooms.session(id)` | `session:<id>` | Auto-joined. Used to kick sockets on logout or revoke |
| `rooms.conversation(id)` | `conv:<id>` | `join_conversation` (authorized) |
| `rooms.chatList(id)` | `clist:<id>` | Server-side on connect (up to 5000 per socket) and on membership changes |
| `rooms.issue(id)` | `issue:<id>` | `join_issue` (authorized) |
| `rooms.showtime(id)` | `showtime:<id>` | `join_showtime` (the showtime must exist; at most 5 per socket) |
| `rooms.hashtag(slug)` | `hashtag:<slug>` | `join` |
| `rooms.supportStaff` | `support:staff` | `/support-list` sockets of users with `support.manage` |
| `all, guests, authenticated, admins, resellers` | broadcast groups | notifications |

## Handshake authentication (`socketAuth.middleware.ts`)

The client sends `socket.handshake.auth`:

```json
{ "token": "<access JWT>", "portal": "acme",
  "signature": "9c1e...", "expiresAt": "1764237600000", "conversationId": "674f...",
  "guestIssues": "6751...:ab12...,6753...:cd34..." }
```

1. **Token present.** It is checked with `resolveCaller`, the same rule as HTTP: the session must be valid and the user active.
   - JWT `TokenExpiredError` → `TOKEN_EXPIRED`.
   - Any other failure → `UNAUTHORIZED`. An invalid token is rejected **even on public namespaces**, so the client knows to refresh.
   - Portal check: `resolveRequestTenant(auth.portal)`. A non-staff user who cannot sign in there → `WRONG_PORTAL`.
   - On success, `socket.data = {userId, userName, role, sessionId, isGuest:false, user}`.
2. **No token on a `user` namespace** → `UNAUTHORIZED`.
3. **`guestable` without a token.**
   - `signature + conversationId + expiresAt` are checked with `verifyConversationSignature`. On success, `allowedConversationId` is set and `userName` becomes `externalUser.name`.
   - `guestIssues` are checked with `verifiedGuestIssueIds`, which sets `guestIssueIds`.
   - If neither credential is present → `UNAUTHORIZED`. An unknown conversation → `NOT_FOUND`.
4. **Public namespaces** continue anonymously (`userName: 'Guest'`).

Errors reach the client as `connect_error` with `err.data.code`.

### Error codes (`SocketErrorCode`)

| Code | Where | Meaning |
|---|---|---|
| `TOKEN_EXPIRED` | handshake | Access token expired. Refresh and reconnect |
| `UNAUTHORIZED` | handshake | Invalid token or session, or missing credentials |
| `WRONG_PORTAL` | handshake | The account belongs to another reseller portal |
| `FORBIDDEN` | ack | Not allowed to join this room |
| `INVALID` | ack | zod validation failed, or the handler threw. Also returned on a client ack timeout |
| `RATE_LIMITED` | ack | Token bucket empty, or too many showtime rooms |
| `NOT_FOUND` | handshake / ack | Unknown conversation (guest) or showtime |

Acks have the shape `{ ok: true }` or `{ ok: false, code }`.

## Inbound guards (`guards.ts`)

- **Per-socket packet budget:** a token bucket with burst 60 and a refill of 20 per second. Over-budget packets are dropped silently; their ack gets `RATE_LIMITED`. After **more than 500 drops** the socket is disconnected (flood protection).
- **`onEvent(socket, event, zodSchema, handler, limit?)`:** every client→server event is registered through this helper.
  - It applies an optional per-event bucket: `LIMITS.join` is burst 20 at 2/s, `LIMITS.typing` is burst 5 at 1/s.
  - It validates the payload with zod (`objectId` = a 24-hex string).
  - It catches sync and async handler errors, logs them and replies `INVALID`.

## Event maps

### Client → server

| Event | Namespace | Payload | Ack | Server rule |
|---|---|---|---|---|
| `join_conversation` | `/chat-messages` | `conversationId` (string) | ✓ | Guest: must equal `allowedConversationId`. User: must be a participant. Otherwise `FORBIDDEN` |

The web client (`services/socket/chat/messages.socket.ts`) checks the join ack on every (re)join; a refused join shows "You no longer have access to this chat" and returns to the list (`useChatMessages` `onAccessLost`). Guest handshakes verify the link signature against the conversation's current `linkVersion`.
| `leave_conversation` | `/chat-messages` | `conversationId` | | |
| `typing` | `/chat-messages`, `/hashtag` | `{conversationId}` / `{slug}` | | Relayed only to rooms this socket has joined |
| `stop_typing` | `/chat-messages` | `{conversationId}` | | Same |
| `join_issue` | `/support-messages` | `issueId` | ✓ | Staff, ticket owner, or a guest whose token covers this guest ticket |
| `leave_issue` | `/support-messages` | `issueId` | | |
| `join_showtime` | `/booking` | `showtimeId` | ✓ | The showtime must exist; at most 5 rooms per socket |
| `leave_showtime` | `/booking` | `showtimeId` | | |
| `join` / `leave` | `/hashtag` | `{slug}` | | |

The client-side `lock_seat` and `release_seat` relays were **removed** on purpose. Seat state comes only from the server after REST calls.

### Server → client (chat and support)

| Event | Namespace / room | Payload example |
|---|---|---|
| `new_message` | `/chat-messages` `conv:<id>` | The `ChatMessage` doc plus `deliveryStatus:'sent'` (see below) |
| `message_deleted` | `conv:<id>` | `{ "conversationId": "674a...", "messageId": "674c..." }` |
| `user_typing` | `conv:<id>` (except the sender) | `{ "conversationId": "674a...", "userId": "674b...", "name": "Asha" }`. `userId` is `null` for guests |
| `user_stop_typing` | `conv:<id>` | `{ "conversationId": "674a...", "userId": "674b..." }` |
| `receipts_update` | `conv:<id>` | See below |
| `conversation_updated` | `/chat-list` `clist:<id>` or `user:<id>` | `{ "conversationId": "674a...", "lastMessageAt": "...", "lastMessageText": "hello", "lastMessageSender": "Asha", "messageCount": 12 }` |
| `unread_changed` | `/chat-list` | `{ "conversationId": "674a...", "count": -1 }`. **`-1` means "refetch counts"** |
| `new_conversation` | `/chat-list` `user:<id>` | The populated conversation (with `participants` preview) |
| `new_reply` | `/support-messages` `issue:<id>` | The `IssueMessage` doc plus `deliveryStatus:'sent'` |
| `status_changed` | `issue:<id>` | `{ "issueId": "6751...", "status": "IN_PROGRESS" }` |
| `receipts_update` | `issue:<id>` | `{ "issueId": "6751...", "userId": "674b...", "messageIds": ["6752..."] }` |
| `issue_updated` | `/support-list` `support:staff` + `user:<owner>` | `{ "issueId": "6751...", "status": "OPEN", "lastActivityAt": "..." }` |
| `unread_changed` | `/support-list` | `{ "issueId": "6751...", "count": -1 }` or `{issueId, count:0, lastReadMessageId}` |

`new_message` example:

```json
{ "_id": "674c...", "conversationId": "674a...", "senderId": "674b...", "senderName": "Asha",
  "contentType": "text", "text": "hello", "attachments": [], "isSystem": false,
  "forwarded": false, "forwardCount": 0, "createdAt": "2026-11-27T09:00:00.000Z",
  "deliveryStatus": "sent" }
```

`receipts_update` (chat) example:

```json
{ "conversationId": "674a...", "userId": "674d...", "messageIds": ["674c..."],
  "readAt": "2026-11-27T09:01:00.000Z", "lastReadAt": "2026-11-27T09:00:00.000Z",
  "lastReadMessageId": "674c...",
  "ticks": { "674c...": { "readCount": 2, "readByAll": false } } }
```

For a guest reader, `externalUserName` replaces `userId`. `ticks` covers at most the 50 newest ids and is left out if computing it fails.

### Server → client (other features)

| Event | Namespace | Payload |
|---|---|---|
| `seat_locked` / `seat_released` / `seat_booked` | `/booking` `showtime:<id>` | `{ "seatId": "A12", "status": "LOCKED" }` (`status` optional) |
| `notification_received` | `/notification-push` | object |
| `status_change` | `/presence` | `{ userId, isOnline, lastSeen? }` |
| `hashtag:viewers`, `hashtag:stats`, `hashtag:typing`, `post:new`, `post:liked` | `/hashtag` | see `events.ts` |

**Presence:** `/presence` has no client events. On connect, `presenceService.handleConnection(userId, sessionId)` runs. A 5-minute heartbeat follows (the service throttles DB writes to 15 min). `handleDisconnect` runs on disconnect. Counting connections across tabs and nodes is handled inside `presenceService`, which this doc does not cover.

## Fan-out (`chatFanout.service.ts`)

- `/chat-list` sockets join `clist:<convId>` for every membership when they connect.
- `syncParticipants` calls `joinListRoom(userIds, convId)`, which does `in(user rooms).socketsJoin(...)` in chunks of 500 rooms. This works across nodes through the adapter.
- `removeParticipantRow` calls `leaveListRoom`. That drops the user's sockets from **both** `clist:` and `conv:`, so a removed member stops receiving messages immediately.
- `emitListActivity` sends one `unread_changed{-1}` and one `conversation_updated` per message to `clist:<id>`. The cost is O(1) no matter how large the group is.
- `emitNewConversationTo(userIds, conv)` sends batched multi-room emits.

## Revocation

- `disconnectSessionSockets(sessionId)` and `disconnectUserSockets(userId)` disconnect matching sockets on **all** namespaces, across nodes.
- The client treats a server disconnect (`io server disconnect`) as a single reconnect attempt. A revoked session then fails the handshake and stops.
- A token refresh does not affect live sockets, because the server only checks the token at the handshake.

## Client (`client/src/services/socket`)

### `connection.ts`: the SocketManager

- `manager = new Manager(VITE_SOCKET_URL, {autoConnect:false, reconnection, attempts:∞, delay 1 s → max 30 s, randomizationFactor 0.5, timeout 20 s, withCredentials})`.
- `createSocket(ns, access, wanted)` passes `auth` as a **callback**. Every connect and reconnect therefore sends the *current* `token`, the `portal` (`portalHeaderValue()`) and, for guestable sockets, the guest credentials.
- `setGuestSocketAuth({signature, expiresAt, conversationId} | null)` sets the guest link and reconnects guestable sockets.
- `connect_error` handling:
  - `TOKEN_EXPIRED`, or `UNAUTHORIZED` while a token is held: `recoverAuth` runs a single-flight `refreshAccessToken()`, the same promise HTTP uses. The authStore subscription then reconnects. If the refresh fails, every non-public socket is disconnected.
  - `UNAUTHORIZED` without a token, or `WRONG_PORTAL`: the socket disconnects and does not loop.
- authStore subscription:
  - Logout disconnects `user` sockets and guestable sockets that have no guest auth. Public sockets reconnect without the old identity.
  - A new token revives sockets that are down. On sign-in, public sockets reconnect so the user is attached.
- `useSocketStatus` (zustand) holds `idle | connected | reconnecting`, computed over the sockets that are currently wanted.

### `emitter-socket.ts`: base class per namespace

- **Ref-counted** `connect()` / `disconnect()`, with a 2 s grace period to absorb StrictMode double mounts and quick route changes.
- **Room registry:** `acquireRoom(key, join, leave)` returns a release function. The room is joined once while any holder exists and is **re-joined after every reconnect**.
- `on(event, cb)` returns an unsubscribe function. There is one underlying socket listener per event, which fans out to subscribers so listeners cannot leak.
- `onReconnect(cb)` runs on every reconnect after the first connect. Hooks use it to **resync** over REST: `useChatMessages`, `useConversations`, `useUnreadCounts` (chat and support), and the support `useChatSocket`.
- The window `online`, `focus` and `visibilitychange→visible` events trigger an immediate reconnect.
- `emitWithAck` uses a 10 s timeout and resolves `{ok:false, code:'INVALID'}` on timeout.

`chatMessagesSocket.joinConversation(id)` holds the room `conv:<id>`. `sendTyping` throttles to one emit every 2 s and sends `stop_typing` automatically after 3 s idle.
**Note:** `joinConversation` emits without an ack, so a `FORBIDDEN` join is silently ignored on the client.

### `ConnectionBanner` (`components/common/ConnectionBanner.tsx`)

Shows "Reconnecting… live updates paused" after the status has been `reconnecting` for **2.5 s**, so brief blips do not cause flicker.

## Sequences

### Connect, token expiry and refresh

```mermaid
sequenceDiagram
  participant H as Hook (e.g. useChatMessages)
  participant E as EmitterSocket
  participant M as SocketManager
  participant S as Server ns middleware
  participant A as /api/auth/refresh
  H->>E: connect() (refs++)
  E->>M: socket.connect()
  M->>S: handshake auth() → {token, portal}
  S-->>M: connect_error {code: TOKEN_EXPIRED}
  M->>A: refreshAccessToken() (single-flight, shared with HTTP)
  A-->>M: new token → authStore
  M->>M: authStore subscription → reconnectWhere(down & wanted)
  M->>S: handshake auth() → {new token, portal}
  S-->>M: connected (joins user:, session:)
  E->>S: rejoin held rooms (join_conversation …)
  E->>H: onReconnect callbacks → REST resync
```

### Send message fan-out

```mermaid
sequenceDiagram
  participant A as Sender (REST)
  participant API as sendMessage
  participant CM as /chat-messages conv:<id>
  participant CL as /chat-list clist:<id>
  participant B as Member with thread open
  participant C as Member online elsewhere
  A->>API: POST /api/chat/conversations/:id/messages
  API->>API: txn: meter + insert + update conversation
  API->>CM: new_message
  CM-->>B: new_message
  API->>CL: unread_changed {count:-1} + conversation_updated
  CL-->>B: (list update)
  CL-->>C: badge refetch + list reorder
  API-->>A: 201 {message, billing}
```

### Read receipts with ticks

```mermaid
sequenceDiagram
  participant R as Reader
  participant API as markMessagesRead
  participant DB as ChatReadCursor
  participant CM as /chat-messages conv:<id>
  participant S as Sender
  R->>API: POST .../messages/read {messageIds}
  API->>DB: advance cursor (monotonic)
  API->>CM: receipts_update {userId, messageIds, lastReadAt, ticks{id:{readCount, readByAll}}}
  CM-->>S: flip ticks (blue when readByAll)
  API->>R: unread_changed {count:-1} to user:<reader> (other devices)
  API-->>R: {success, markedIds}
```

### Seat updates

```mermaid
sequenceDiagram
  participant V as Viewer
  participant B as /booking
  participant U as Buyer (REST)
  participant API as booking.controller
  V->>B: join_showtime(showtimeId, ack)
  B-->>V: ack {ok:true}
  U->>API: lock / release / book seats
  API->>B: emitSeatEvent → showtime:<id>
  B-->>V: seat_locked / seat_released / seat_booked {seatId, status?}
```

## How to add a new event

1. **Contract:** add it to `ClientToServerEvents` or `ServerToClientEvents` in `server/src/socket/events.ts`. Mirror the change in `client/src/services/socket/events.ts`. If it needs a new room, add a `rooms.*` helper. For a new namespace, add it to `NS` and `NS_ACCESS` and register it in `REGISTER` in `socket/index.ts`.
2. **Inbound (client → server):** in the channel's `register*Handlers`, use `onEvent(socket, 'my_event', zodSchema, handler, LIMITS.x)`.
   - Authorize with `socket.data`. Never trust identity fields in the payload.
   - Reply with `allow(ack)` or `deny(ack, code)`.
3. **Outbound (server → client):** add a typed `emitX(namespace, …)` helper in the channel file and call it **after** the DB commit, inside `try {}`.
   - Use the namespace accessor (`get*Namespace()`). It is inert in tests and in the worker.
   - For list-style fan-out to many members, emit to a shared room (as `chatFanout` does) rather than looping over users.
4. **Client:**
   - Subscribe with `xxxSocket.on('my_event', cb)` inside a hook, and call the returned unsubscribe in cleanup.
   - Hold rooms with `acquireRoom`.
   - Add `onReconnect` resync when missed events would leave the state stale.
5. **Verify:** add a check to `server/scripts/rt-e2e.ts` and run it (below).

## End-to-end check: `server/scripts/rt-e2e.ts`

A documented dev tool (smoke test against a running dev stack; credentials from env vars with fallbacks — see [operations.md](./operations.md#realtime-smoke-test-serverscriptsrt-e2ets)). Run it inside the dev server container:

```bash
npx tsx scripts/rt-e2e.ts
```

It reads passwords from `server/test-accounts.local` (a local file that is not documented elsewhere) and gets past the captcha by minting a dev captcha token (`createCaptchaToken`). It retries login with the portal from a `WRONG_PORTAL` response.
