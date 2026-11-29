# REST API

All paths are relative to the API origin. Mount points are defined in `server/src/app.ts`.

## Conventions

### Response envelopes

**Convention.** Every response carries `success`. Success payloads keep their
existing per-module shape (below) so current clients do not break. **Every
error body has a machine-readable `code`**:

```json
{ "success": false, "code": "NOT_FOUND", "message": "Conversation not found" }
```

- New code throws `Errors.*` / `ApiError` and lets the central error middleware
  build the body (`{success:false, code, message, details?}`).
- Older handlers that answer inline get a status-derived `code` added by
  `core/http/envelope.middleware.ts` (`ensureErrorCode`, mounted first in
  `app.ts`): 400 `BAD_REQUEST`, 401 `UNAUTHORIZED`, 402 `PAYMENT_REQUIRED`,
  403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`, 410 `GONE`, 422
  `UNPROCESSABLE`, 429 `RATE_LIMITED`, 5xx `INTERNAL_ERROR`. A handler-supplied
  code is never overwritten.
- Message-content validation keeps `reason` and adds `code: "VALIDATION_ERROR"`:
  `{ success:false, code:"VALIDATION_ERROR", reason:"empty_text" }`.
- Specific codes in use: `WRONG_PORTAL`, `SERVICE_NOT_ENABLED`, `INSUFFICIENT_FUNDS`,
  `GROUP_FULL`, `TICKET_CLOSED`, `INVITE_INVALID`, `API_KEY_MISSING`,
  `INVALID_API_KEY`, `ACCOUNT_INACTIVE`, `SIGNATURE_MISSING`, `INVALID_SIGNATURE`.

Success shapes per module:

| Module | Success shape |
|---|---|
| Chat (`chat.controller`, `chatPublic`, `chatForward`, `longtext`) | `{ success: true, <topLevelFields…> }`, e.g. `{success, conversation}` or `{success, messages, …}` |
| Chat API key management (`chatApi` create / signed-url) | `{ success: true, data: {...} }` |
| Chat guest (`chatApi` guest routes) | Top-level fields (`{success, conversation}`, `{success, message, billing}`); `/subscription` returns `{success, data:{canSend}}` |
| Support | Top-level fields; list endpoints always `{success, issues, pagination:{total,page,limit,totalPages}}` |
| Webhook endpoints | `{ success: true, data: {...} }` via `ok()` |

`sendError` maps errors as follows:
- `ApiError` keeps its status and code.
- Mongoose `ValidationError` → `400 VALIDATION_ERROR {details.fieldErrors}`.
- `CastError` → `400 "Invalid <path>"`.
- E11000 → `409 CONFLICT`.
- Plain `Error`s whose message matches "not found" → 404. Messages matching "invalid / required / must …" → 400.
- Anything else → `500 INTERNAL_ERROR "Internal Server Error"`.

zod `parse()` failures → `400 {code:'BAD_REQUEST', message:'Validation failed', details:{fieldErrors:{path: msg}}}`.

### Pagination

1. **Page/limit** (`utils/pagination.ts`): `?page=1&limit=N`. `limit` is clamped to 1..50 and `page` to 1..10 000. Responses carry `pagination: {total, page, limit, totalPages}`.
2. **Message cursors** (`core/messaging/messageFetch.service.ts`): the cursor string is `"<ISO createdAt>_<messageId>"`. Message pages return:

```json
{ "messages": [], "hasBefore": true, "hasAfter": false,
  "beforeCursor": "2026-11-27T10:00:00.000Z_6746...", "afterCursor": "2026-11-27T10:05:00.000Z_6746...",
  "targetIndex": 12 }
```

   Pass `?before=<beforeCursor>` to load older messages and `?after=<afterCursor>` to load newer ones. `?around=<messageId>` centres the page on a message and sets `targetIndex`. `?anchor=<messageId>` opens at the last-read position. `?latest=true` loads the newest page. `limit` defaults to 20 with a maximum of 50. Messages are returned in ascending time order.
3. **Opaque tokens** (message info): `readersAfter` / `notReadAfter` are base64url tokens, returned as `readersNextCursor` / `notReadNextCursor`.

### Common errors on every `/api/chat` and `/api/issues` route

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Missing or invalid token on authenticated routes |
| 403 | `WRONG_PORTAL` | The account belongs to another reseller portal |
| 403 | `SERVICE_NOT_ENABLED` | An authenticated caller lacks the Chat or Support service |
| 429 | — | `apiRateLimiter`: 300 requests per 60 s per IP across all of `/api` |

### Billing on sends

Every message send (user, guest, longtext, each forward target) is metered in a transaction. When the meter refuses:

- `402 {success:false, code:'INSUFFICIENT_FUNDS', message, details}` when the balance or credit is exhausted.
- `403 {success:false, code, message, details}` when there is no access.
- `404 {code:'NOT_FOUND', message:'Billing account owner not found'}`.

Successful sends return `billing: {cost, units, balance}`. `balance` is `null` for postpaid or unlimited accounts.

---

## 1. Conversations (`/api/chat`, Bearer)

### GET `/api/chat/conversations`
Lists the caller's active conversations.

| Query | Type | Default |
|---|---|---|
| `page`, `limit` | int | 1, 20 |
| `q` | string. Regex-escaped and matched against title, externalUser name/email and the peer's name/username | |
| `type` | `direct\|group\|system\|api` | all |
| `sortBy` | `activity\|created\|name` | `activity` |
| `sortOrder` | `asc\|desc` | `desc` |

```json
{ "success": true,
  "conversations": [{ "_id": "674a...", "type": "direct", "title": "Asha", "avatarUrl": "...",
     "publicName": "dm-x8k2...", "participantCount": 2, "lastMessageAt": "2026-11-27T09:00:00.000Z",
     "lastMessageText": "hi", "lastMessageSender": "Asha", "messageCount": 4, "isActive": true,
     "peer": { "_id": "674b...", "name": "Asha", "username": "asha", "avatar": null } }],
  "pagination": { "total": 1, "page": 1, "limit": 20, "totalPages": 1 } }
```

### POST `/api/chat/conversations`
Body: `{ type: 'direct'|'group', participantIds: string[], title?, publicName?, settings?: {onlyAdminsCanPost?, maxMembers?} }`. The creator is always added. Invalid ids are silently dropped.

| Status | Body |
|---|---|
| 201 | `{success, conversation}`. `conversation` includes `participants` (a preview: `_id,name,username,avatar,role`), `myRole` and `myMutedUntil` |
| 200 | `{success, conversation, existing: true}` when a direct conversation already exists |
| 400 | `type and participantIds are required` / `publicName is required for group conversations` / publicName validation message / `publicName is only user-settable on group conversations` / `Direct chats need exactly 2 participants` / `Groups need at least 2 participants` / `Invalid conversation type` / zod `Validation failed` (settings; `maxMembers` 2..CHAT_MAX_GROUP_MEMBERS) |
| 409 | `Public name is already taken`; `{code:'GROUP_FULL', message:'This group is full (max N members)', details:{maxMembers}}` |

Publishes webhook `conversation.created`. Emits `new_conversation` over the socket.

### GET `/api/chat/conversations/:id`
`{success, conversation}` (with participants preview, `myRole`, `myMutedUntil`). Returns 404 `Conversation not found` for non-members.

### GET `/api/chat/conversations/:id/members?page&limit(15)&q`
```json
{ "success": true,
  "members": [{ "_id": "674b...", "name": "Asha", "username": "asha", "avatar": null, "bio": "",
    "role": "owner", "joinedAt": "2026-11-20T08:00:00.000Z", "isCreator": true, "isYou": false }],
  "pagination": { "total": 3, "page": 1, "limit": 15, "totalPages": 1 },
  "conversation": { "_id": "674a...", "type": "group", "title": "Crew", "createdBy": "674b...",
    "publicName": "crew", "participantCount": 3,
    "settings": { "onlyAdminsCanPost": false, "maxMembers": 5000 }, "myRole": "member" } }
```
Errors: 400 `Invalid conversation id`, 404 `Conversation not found`.

### PATCH `/api/chat/conversations/:id`
Body `{title?, avatarUrl?}`. Owner or admin only, groups only. Returns `{success, conversation}`. Errors: 404 `Conversation not found or not a group`, 403 `Only group owners and admins can edit the group`.

### PATCH `/api/chat/conversations/:id/settings`
Body (strict zod): `{onlyAdminsCanPost?: boolean, maxMembers?: int 2..CHAT_MAX_GROUP_MEMBERS}`. Owner or admin. Returns `{success, settings:{onlyAdminsCanPost, maxMembers}}`. Errors: 404 `Group not found`, 403, 409 `maxMembers is below the current member count`.

### PUT `/api/chat/conversations/:id/mute`
Body `{mutedUntil: ISO-datetime|null}` or `{minutes: int 0..52 560 000}`. `minutes: 0` unmutes, and `minutes` takes precedence over `mutedUntil`. Returns `{success, mutedUntil}`. Error: 404.

### POST `/api/chat/conversations/:id/revoke-guest-link`
Owner/admin of the conversation. Bumps `linkVersion` (part of every guest-link signature), so all outstanding signed links stop working (401 `INVALID_SIGNATURE`) and connected guest sockets are dropped. Returns `{success, linkVersion}`. Mint a new link with `POST /api/public/chat/conversation/signed-url`.

## 2. Members & roles

### POST `/api/chat/conversations/:id/participants`
Body `{userIds: string[]}` with 1..500 ids. Owner or admin, groups only. Returns `{success, conversation, added: string[]}`. Errors: 400 `userIds required` / `Add at most 500 members per request`, 404 `Group not found`, 403, 409 `GROUP_FULL`. Publishes `member.added` for each new member.

### DELETE `/api/chat/conversations/:id/participants/:userId`
Removes the target, or leaves the group when the target is the caller. Owner can remove anyone; admin can remove members only. Returns `{success, conversation, newOwnerId: string|null}`. The group is deactivated if fewer than 2 members remain. Errors: 400 `Invalid user id`, 404 `Group not found` / `Member not found`, 403. Publishes `member.removed`.

### PATCH `/api/chat/conversations/:id/members/:userId`
Body `{role: 'owner'|'admin'|'member'}`. Returns `{success, userId, role}`. Errors: 400 `Invalid id` / zod, 404 `Group not found` / `Conversation not found` / `Member not found`, 403 with `code:'FORBIDDEN'` and one of these messages: `Only the owner can transfer ownership`, `Transfer ownership before changing the owner's role`, `Only owners and admins can promote members`, `Only the owner can demote admins`.

## 3. Messages

### GET `/api/chat/conversations/:id/messages`
Malformed or unknown ids and non-members get 404 `NOT_FOUND` (the id is validated before use).
Query: `before | after | around | anchor | latest=true`, `limit` (20, max 50). With none of these, the server does a **smart initial load**: if there are unread messages it anchors at the last-read message, otherwise it loads the latest page.
```json
{ "success": true, "messages": [{ "_id": "674c...", "conversationId": "674a...", "senderId": "674b...",
   "senderName": "Asha", "contentType": "text", "text": "hello", "attachments": [], "isSystem": false,
   "forwarded": false, "forwardCount": 0, "createdAt": "2026-11-27T09:00:00.000Z",
   "isYou": true, "deliveryStatus": "read", "readCount": 2, "readByAll": false }],
  "hasBefore": false, "hasAfter": false, "beforeCursor": "...", "afterCursor": "...",
  "lastReadMessageId": "674c..." }
```
Only the caller's own messages carry `deliveryStatus`, `readCount` and `readByAll`. Errors: 403 `Not a participant`, 404 `Target message not found`.
**Note:** `:id` is passed to `new ObjectId()` before the membership check, so a malformed id produces a 500 or 400 instead of 404.

### POST `/api/chat/conversations/:id/messages`
Body (`contentTypeValidator.ts`):

| Field | Notes |
|---|---|
| `contentType` | `text` (default), `emoji`, `contact`, `location`, `date`, `event`, `image`, `file`, `system` (the last three take only `text` and `attachments`) |
| `text` | Required and non-blank for `text`. Optional caption for the others. A text message that is a single emoji is converted to `emoji` |
| `emoji` | 1–8 chars |
| `contact` | `{name?, phone, countryCode}` |
| `location` | `{lat, lng, label?}` |
| `date` | `{iso:'YYYY-MM-DD', label?}` |
| `event` | `{title, startsAt, endsAt?, location?, description?}` |
| `attachments` | string[] |
| `replyTo` | `{messageId, senderName, text}` |

```json
{ "success": true,
  "message": { "_id": "674c...", "contentType": "text", "text": "hello", "isYou": true,
    "deliveryStatus": "sent", "forwarded": false, "readCount": 0, "readByAll": false, "createdAt": "..." },
  "billing": { "cost": 0.02, "units": 2, "balance": 98.4 } }
```
Errors: 404 `Conversation not found or inactive`, 403 `Cannot reply to system conversations` / `Only admins can post in this group`, 400 `{success:false, reason}` where `reason` is one of `invalid_type, mixed_payload, empty_text, missing_emoji, invalid_contact, invalid_location, invalid_date, invalid_event`, and the billing errors 402/403.

### DELETE `/api/chat/conversations/:id/messages/:messageId`
Soft delete: `text` becomes `"This message was deleted"`, `contentType` becomes `system`, `attachments` becomes `[]`. The caller must be a member; members may delete their own messages and group owners/admins any message. System messages (incl. already-deleted ones) cannot be deleted. Returns `{success, message}`. Errors: 404 (not a member / unknown message), 403 `FORBIDDEN` (not yours, or a system message). Emits `message_deleted`.

### POST `/api/chat/conversations/:id/messages/read`
Body `{messageIds: string[]}`. Invalid ids are dropped and at most 200 are used. Moves the caller's cursor forward to the newest of them. Returns `{success, markedIds}` (the ids that became read). Error: 404. Emits `receipts_update` and `unread_changed`.

### GET `/api/chat/conversations/:id/messages/:messageId/seen?names=N`
- Direct: `{success, messageId, count, seen}`.
- Group: `{success, messageId, count, readers?}`. `readers` is included when `names>0`, with a maximum of 50.

Errors: 400 `Invalid id`, 404.

### GET `/api/chat/conversations/:id/messages/:messageId/info?limit=20&readersAfter&notReadAfter`
Only available for the caller's **own** message.
```json
{ "success": true, "messageId": "674c...", "totalRecipients": 4, "readCount": 1, "deliveredSupported": false,
  "readers": [{ "userId": "674d...", "name": "Ravi", "username": "ravi", "avatar": null, "readAt": "2026-11-27T09:01:00.000Z" }],
  "readersNextCursor": null,
  "notRead": [{ "userId": "674e...", "name": "Mia", "username": "mia", "avatar": null }],
  "notReadNextCursor": "MjAyNi0x..." }
```
`limit` is 1..100. Errors: 400, 404, 403 `Message info is only available for your own messages`.

### POST `/api/chat/messages/:messageId/forward`
Body (strict): `{conversationIds: string[1..5, unique], note?: string 1..1000}`. Every target is validated before anything is sent.

| Status | Body |
|---|---|
| 201 | Every target succeeded: `{success:true, forwarded:N, results:[{conversationId, ok:true, messageId, noteMessageId?}]}` |
| 207 | Some targets succeeded: `success:false`, and the failed results carry `error` (for example a billing message) |
| 402 | No target succeeded during the send phase |
| 404 | Source message missing or not readable; or **all** invalid targets are not found (`results` lists them) |
| 403 | At least one target refused posting: `{message:'Some targets cannot receive this message', results}` |
| 422 | Message cannot be forwarded (`system`, `longtext`, `chatbot_template`, deleted, or re-validation failed with a `reason`) |
| 400 | zod validation |

### Unread & search
- **GET `/api/chat/unread-counts`** returns `{success, counts:{convId: 1..100}, lastReadMap:{convId: msgId}, mutedMap:{convId: ISO}}`. At most 200 most-recently-active conversations are evaluated, and 100 means "99+".
- **GET `/api/chat/users/search?q&page&limit(15)`** returns `{success, users:[{_id,name,username,avatar,bio}], pagination}`, excluding the caller. **Note:** `q` is used as a raw `RegExp` without escaping (a ReDoS and regex-error risk), unlike the conversation search.

## 4. Longtext (messages over 1000 chars)

Three phases: start, chunk(s), complete. Sessions and in-flight chunks expire after 1 h.

| Route | Body | Success | Errors |
|---|---|---|---|
| POST `/api/chat/longtext/start` | `{text: 1..1000}` (head) | `{success, uploadId}` | 400 `{reason:'invalid_text'}` or a service `reason` |
| POST `/api/chat/longtext/chunk` | `{uploadId, index: int ≥0, content: 1..100000}`. Re-sending the same index replaces that chunk | `{success, ok:true}` | 400 `uploadId required` / index / content, 400 `{reason:'session_expired'}`, 403 `Forbidden`, 400 `{reason:'too_many_chunks'}` (more than the message cap allows, 1 chunk today) |
| POST `/api/chat/conversations/:id/messages/longtext` | `{uploadId, expectedChunkCount: int ≥1, replyTo?}` | 201 `{success, message, billing}` | 400 `Invalid conversation id`, 404, 403 posting refusal, 400 `{reason:'session_expired'}`, 403, 400 `{reason:'missing_chunks', expected, got}`, 402, 500 `Metering did not run` |
| GET `/api/chat/messages/:messageId/chunks/next/:chunkId` | — | `{success, content, nextChunkId: string\|null}` | 400, 404, 403 `Forbidden` / `Chunk not found for this message` |

Billing uses the length computed on the server: head plus all chunks. Completion (user and guest) runs the same post-send hook as a normal send: socket fan-out, `message.created` webhook (via the outbox, staged in the send transaction), read cursor and chatbot trigger.

## 5. Public, invites & join requests

| Method & path | Auth | Body / query | Success | Errors |
|---|---|---|---|---|
| GET `/api/chat/public/:publicName` | optional | — | `{success, conversation:{_id,type,title,avatarUrl,publicName,participantCount,createdAt}, membership:{isMember,canRequestToJoin,authenticated}, pendingRequest}` | 400, 404 `Chat not found`, 403 `This chat is not publicly accessible` |
| POST `/api/chat/conversations/:id/public-name` | owner/admin, group | `{publicName}` | `{success, conversation:{_id, publicName}}` | 400, 403, 404, 409 `Public name is already taken` |
| POST `/api/chat/conversations/:id/join-requests` | user | `{message?}` (≤500) | 201 (new) or 200 (existing pending): `{success, request:{_id,status,createdAt}, created}` | 400 `Invalid conversation id` / `Only group conversations accept join requests`, 404, 409 `{message:'Already a member', alreadyMember:true}` |
| GET `/api/chat/conversations/:id/join-requests?status=pending\|approved\|rejected&page&limit(15)` | owner/admin | | `{success, requests, pagination, pendingTotal}` | 400, 403, 404 |
| POST `.../join-requests/:requestId/approve` | owner/admin | | `{success, request:{_id,status,resolvedAt}}`. Adds the requester as a member | 400 `Invalid request id`, 404 `Request not found or already resolved`, 409 `GROUP_FULL` |
| POST `.../join-requests/:requestId/reject` | owner/admin | | same shape | same |
| POST `/api/chat/conversations/:id/invites` | owner/admin, group | `{expiresInMs?: number, maxUses?: number}` | 201 `{success, invite:{_id,token,expiresAt,maxUses,usesCount,revoked,createdAt,createdBy}}` | 400, 403, 404 |
| GET `/api/chat/conversations/:id/invites?page&limit(15)` | owner/admin | | `{success, invites, pagination}` | |
| DELETE `/api/chat/conversations/:id/invites/:inviteId` | owner/admin | | `{success, invite}` (`revoked:true`) | 400 `Invalid invite id`, 404 `Invite not found` |
| GET `/api/chat/invites/:token` | optional | | `{success, conversation:{_id,type,title,avatarUrl,publicName,participantCount}, invite:{expiresAt,usesCount,maxUses}, membership:{isMember,authenticated}}` | 404 `Invite link is invalid or expired` / `Chat not found`, 400 `Invite does not point to a group chat` |
| POST `/api/chat/invites/:token/accept` | user | | `{success, conversationId, alreadyMember?}`. Membership and the group cap are checked first; a use is consumed (`usesCount < maxUses`, conditional update) in the same transaction as the member insert, so a full group or an existing member never spends a use | **410** `INVITE_INVALID`, 404 `Chat not found`, 409 `GROUP_FULL` |

**Note:** `requireOwnerConversation` returns its error responses itself. The invite `expiresInMs` and `maxUses` values are not validated beyond `> 0`.

## 6. Chat API: API key management (`/api/public/chat`)

Headers: `x-api-key`, `x-api-secret`. Requires the Chat service on the key owner. **These routes use the `{success, data}` envelope.**

### POST `/api/public/chat/conversation`
Body `{name, email, externalId?: string (16-64 of A-Z a-z 0-9 - _), expiryMinutes?: number (1..10080, default 5)}`. Finds or creates the `api` conversation for this owner and **key**: the `externalId` when sent, otherwise the email (stored as `externalUser.key`, unique per owner).

Send a random `externalId` per chat whenever end users type their own email (for example a website contact form). Without it, anyone who enters a visitor's email gets a signed link to that visitor's existing conversation. With it, the same email can have several conversations, and only the caller who holds the id can find one again (then use `/signed-url` with the conversation id).
```json
{ "success": true, "data": {
  "conversation": { "_id": "674f...", "type": "api", "publicName": "api-...", "createdBy": "674b...",
     "externalUser": { "name": "Jane", "email": "jane@example.com" }, "participantCount": 1, "isActive": true },
  "signedUrl": "https://app.example.com/chat/674f...?signature=9c1e...&expiresAt=1764237600000",
  "expiresAt": 1764237600000, "existing": false } }
```
Status **201** when the conversation is created (also emits `new_conversation` to the owner and publishes `conversation.created`), **200** when an existing one is returned (`existing: true`). Errors: 400 `Name and email are required`, 401 `API_KEY_MISSING` / `INVALID_API_KEY` / `ACCOUNT_INACTIVE`, 403 `WRONG_PORTAL`.

**Tenant handling (all API-key routes).** A key belongs to an account. When the request sends `X-Reseller`, the key owner must belong to that portal (staff exempt) or the call is refused with 403 `WRONG_PORTAL`; without the header the portal is not enforced.

### POST `/api/public/chat/conversation/signed-url`
Body `{conversationId, expiryMinutes?}`. Only conversations of type `api` created by the key owner are accepted. Returns `{success, data:{signedUrl, expiresAt}}`. Errors: 400 `Conversation ID is required` / `Invalid conversation ID`, 404.

## 7. Chat API: guest (signed link)

Every route requires `?signature=<hex>&expiresAt=<ms>`. Missing values → 401 `SIGNATURE_MISSING`; bad, expired or revoked links → 401 `INVALID_SIGNATURE`; unknown conversation → 404. The signature covers the conversation id, expiry and the conversation's `linkVersion`.

**Guest identity.** The guest is identified by a stable `guestId` (HMAC of the conversation id, stored on `externalUser.guestId`), not by display name: it keys the guest's read cursor, longtext uploads and message ownership (`ChatMessage.senderGuestId`). A conversation without a stored name works (display name falls back to `Guest`).

| Method & path | Body | Success |
|---|---|---|
| GET `/api/public/chat/conversation/:id` | | `{success, conversation:{_id, type, title, avatarUrl, isActive, lastMessageAt, createdAt, externalUser:{name, guestId}, peer:{_id,name,username,avatar}|null}}` (minimal DTO — no `createdBy`, no email)|null}}` |
| GET `/api/public/chat/conversation/:id/messages` | query as for the user endpoint | `{success, messages, hasBefore, hasAfter, beforeCursor, afterCursor, targetIndex?, lastReadMessageId}` |
| GET `/api/public/chat/conversation/:id/subscription` | | `{success, data:{canSend: boolean}}` (does not reveal the owner's balance) |
| POST `/api/public/chat/conversation/:id/messages` | same as the user send | 201 `{success, message, billing}`, billed to the owner. 400 `{reason}`, 404 `Inactive conversation`, 400 `Conversation has no owner to bill`, 402 |
| POST `/api/public/chat/conversation/:id/messages/read` | `{messageIds}` | `{success, markedIds}` |
| DELETE `/api/public/chat/conversation/:id/messages/:messageId` | | `{success, message}`; only the guest's own messages (by `guestId`); 403 otherwise or for system messages; 404 unknown |
| POST `.../longtext/start`, `.../longtext/chunk`, `.../longtext/complete` | same as the user longtext flow (`complete` takes `{uploadId, expectedChunkCount, replyTo?}`) | same shapes |
| GET `.../messages/:messageId/chunks/next/:chunkId` | | `{success, content, nextChunkId}` |

Guest sends (normal and longtext) apply the same `postingRefusal` as members: 403 for `system` conversations.

## 8. Support (`/api/issues`)

| Method & path | Auth | Body / query | Success | Errors |
|---|---|---|---|---|
| POST `/api/issues` | optional; `publicWriteRateLimiter` (20 per 10 min per IP) | `{category, title, description, priority?, metadata?, guestInfo?:{name,email}}` | 201 `{success, issue, guestToken?}` | 400 `User or Guest info required`, 400 `VALIDATION_ERROR` |
| GET `/api/issues/my?page&limit&guestTickets=id:tok,...` | optional | | `{success, issues, pagination}` | anonymous with no tokens → `{success, issues:[], pagination:{total:0,page,limit,totalPages:1}}` (same shape) |
| GET `/api/issues/all?page&limit` | `support.manage` permission | | `{success, issues, pagination}` | 401, 403 |
| GET `/api/issues/unread-counts` | user | | `{success, counts, lastReadMap}` | |
| GET `/api/issues/:id/messages` | owner / staff / `x-guest-token` | `before\|after\|around\|anchor`, `limit` | `{success, messages, hasBefore, hasAfter, beforeCursor, afterCursor, targetIndex?}`. Each message has `isYou` and `deliveryStatus` | 404 `Ticket not found` (also returned when access is denied) |
| POST `/api/issues/:id/replies` | owner / staff / guest token (anonymous only) | `{text, replyTo?}` | **200** `{success, message:{...,deliveryStatus:'sent', isYou:true}, status}` | 404, 403 `Unauthorized`, 409 `TICKET_CLOSED`, 400 validation |
| POST `/api/issues/:id/messages/read` | owner / staff / `x-guest-token` | `{messageIds}` | `{success, updated: N}` | 401, 404 |
| PATCH `/api/issues/:id/status` | staff: any status; owner or guest token: `CLOSED` only | `{status: OPEN\|IN_PROGRESS\|RESOLVED\|CLOSED}` | `{success, message:'Ticket status updated to X'}` | 400 `Invalid status`, 401, 403 `Unauthorized status transition`, 404 |

**Notes:**
- Reply status rules (`statusAfterReply`): a staff reply moves `OPEN` → `IN_PROGRESS` and leaves other statuses alone; a customer reply on `RESOLVED` reopens to `OPEN` and adds a `System` note ("Ticket reopened by customer reply."); a customer reply on `CLOSED` is refused (409 `TICKET_CLOSED`, open a new ticket).
- Guests mark replies read with their ticket token; the position is stored on the ticket (`guestLastReadAt`) and drives staff read ticks.
- `text` on a reply is only validated by the Mongoose `required` rule.

## 9. Webhook endpoints (`/api/webhooks/endpoints`, Bearer, `{success, data}`)

Every route is scoped to the caller's own endpoints. Another account's endpoint id returns 404.

| Method & path | Body | Success (`data`) | Errors |
|---|---|---|---|
| GET `/` | | `{endpoints:[Endpoint], availableEvents:[...]}` | |
| POST `/` | strict `{url, events:[1..7], description?(≤200), active?}` | 201 `{endpoint, secret}` (**the secret is shown only once**) | 400 validation (`Must be a public https URL on the default port`), 409 `At most 20 webhook endpoints per account` |
| GET `/:id` | | `{endpoint}` | 404 |
| PATCH `/:id` | strict, all fields optional. `active:true` resets the failure counter and disabled state | `{endpoint}` | 400, 404 |
| DELETE `/:id` | | `{deleted:true}` (also deletes its deliveries) | 404 |
| POST `/:id/rotate-secret` | | `{endpoint, secret}` | 404 |
| POST `/:id/test` | | 202 `{deliveryId}` (`webhook.test` event) | 404 |
| GET `/:id/deliveries?page&limit(20)` | | `{deliveries:[{id,eventId,event,status,attempts,responseStatus,error,durationMs,lastAttemptAt,deliveredAt,createdAt}], pagination}` | 404 |
| POST `/:id/deliveries/:deliveryId/redeliver` | | 202 `{deliveryId, status:'pending'}` | 404, 409 `Endpoint is disabled; re-enable it first` |

`Endpoint`:
```json
{ "id": "6750...", "url": "https://hooks.example.com/chat", "description": null,
  "events": ["message.created"], "active": true, "secretHint": "…a9Qz",
  "consecutiveFailures": 0, "disabledReason": null, "disabledAt": null,
  "lastDeliveryAt": null, "lastSuccessAt": null, "createdAt": "...", "updatedAt": "..." }
```
