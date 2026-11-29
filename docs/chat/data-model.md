# Data Model

Sources: `server/src/modules/chat/models/*.ts`, `server/src/modules/support/support.model.ts`, `server/src/modules/webhooks/webhook.models.ts`. Collection names are the Mongoose defaults: lowercase and pluralised.

## ER diagram

```mermaid
erDiagram
  User ||--o{ ConversationParticipant : "member of"
  Conversation ||--o{ ConversationParticipant : has
  Conversation ||--o{ ChatMessage : contains
  Conversation ||--o{ ChatReadCursor : "read state"
  User ||--o{ ChatReadCursor : "userId (or externalUserName)"
  ChatMessage ||--o| MessageChunk : "startChunkId (longtext)"
  MessageChunk ||--o| MessageChunk : nextChunkId
  LongtextUpload ||--o{ MessageChunk : "uploadId (in flight)"
  Conversation ||--o{ ConversationInvite : invites
  Conversation ||--o{ ConversationJoinRequest : "join requests"
  User ||--o{ ConversationJoinRequest : requests
  User ||--o{ Issue : opens
  Issue ||--o{ IssueMessage : contains
  Issue ||--o{ IssueReadCursor : "read state"
  User ||--o{ WebhookEndpoint : owns
  WebhookEndpoint ||--o{ WebhookDelivery : deliveries
```

---

## Chat

### Conversation (`conversations`)

| Field | Type | Req | Default | Notes |
|---|---|---|---|---|
| `type` | `'direct'\|'group'\|'system'\|'api'` | ✓ | | |
| `title` | String (trim) | | | Group or system name. Direct titles are computed per viewer (`attachDirectPeer`). |
| `avatarUrl` | String | | | |
| `createdBy` | ObjectId → User | | | For `api`, the API key owner, who is also the **billing account** for guest messages |
| `publicName` | String (trim, lowercase) | ✓ | | Slug. User-chosen for groups, auto-generated (`generateAutoPublicName`) otherwise |
| `externalUser` | `{name, email(lowercase), guestId}` | | | `api` conversations only: the guest. `guestId` = HMAC of the conversation id, set on the first signed request; keys guest cursors, uploads and message ownership (`name` is display-only) |
| `linkVersion` | Number ≥0 | | 0 | Part of every guest-link signature; `POST /conversations/:id/revoke-guest-link` increments it to revoke all links |
| `participantCount` | Number ≥0 | | 0 | Denormalised. Updated transactionally with participant writes |
| `lastMessageId` / `lastMessageAt` / `lastMessageText` / `lastMessageSender` | ObjectId / Date / String / String | | | Preview for the list |
| `messageCount` | Number | | 0 | |
| `isActive` | Boolean | | true | Soft close. Groups are deactivated when fewer than 2 members remain |
| `chatbotDisabled` | Boolean | | false | Set by the chatbot module |
| `settings.onlyAdminsCanPost` | Boolean | | false | Announcement mode |
| `settings.maxMembers` | Number ≥2 | | | Effective cap is `min(this, CHAT_MAX_GROUP_MEMBERS)` |
| `createdAt` / `updatedAt` | Date | | | timestamps |

| Index | Why |
|---|---|
| `{lastMessageAt:-1}` | Sort the conversation list by activity |
| `{publicName:1}` unique, partial `{publicName:{$type:'string'}}` | Slug namespace; `GET /public/:publicName` lookup |
| `{type:1, title:1}` | Deduplication of system conversations (one per recipient and title) |
| `{type:1, createdBy:1, 'externalUser.email':1}` unique, partial `{type:'api'}` | One api conversation per (key owner, guest email). `createApiConversation` returns the existing one. |

`publicName` is required on every conversation, so every document occupies the slug namespace; the partial filter is harmless and only guards against documents that lack the field.
### ChatMessage (`chatmessages`)

| Field | Type | Req | Default | Notes |
|---|---|---|---|---|
| `conversationId` | ObjectId → Conversation | ✓ | | |
| `senderId` | ObjectId → User | | | `null` for guests and system |
| `senderName` / `senderAvatarUrl` | String | ✓ / | | |
| `senderGuestId` | String | | | Signed-link guest sender (`externalUser.guestId`); delete ownership for guests |
| `contentType` | `text, emoji, contact, location, image, file, system, date, event, longtext, chatbot_template` | | `text` | A deleted message becomes `system` |
| `text` | String | ✓ | | For non-text types, a preview is generated on the server. For longtext, the first ≤1000 chars |
| `attachments` | [String] | | [] | URLs |
| `emoji` | String | | | Only valid with `contentType: emoji`. 1–8 graphemes |
| `contact` | `{name?, phone(3–20), countryCode(/^\+\d{1,4}$/)}` | | | |
| `location` | `{lat[-90,90], lng[-180,180], label?}` | | | |
| `date` | `{iso(YYYY-MM-DD), label?}` | | | |
| `event` | `{title, startsAt(ISO), endsAt?, location?, description?}` | | | |
| `startChunkId` / `endChunkId` / `fullLength` | ObjectId / ObjectId / Number | | | Longtext only. `fullLength > 1000` |
| `replyTo` | `{messageId, senderName, text}` | | | Snapshot |
| `isSystem` | Boolean | | false | |
| `forwarded` / `forwardCount` | Boolean / Number | | false / 0 | |
| `forwardedFromMessageId` | ObjectId | | | `select:false`, removed from `toObject`/`toJSON`. Kept for abuse tracing only |
| `chatbotTemplate` | `{templateId, name, headers[], bodies[], footers[]}` | | | Required when `contentType: chatbot_template` |

A `pre('validate')` hook enforces these cross-field rules. A payload for one type is rejected on any other type, and empty subdocuments are removed.

| Index | Why |
|---|---|
| `{conversationId:1, createdAt:-1, _id:-1}` | `loadLatest` / `loadOlder` composite-cursor pages; unread `countDocuments(..., {limit:100})` |
| `{conversationId:1, createdAt:1, _id:1}` | `loadNewer` |

### ConversationParticipant (`conversationparticipants`)

This collection is the **only** source of truth for membership.

| Field | Type | Req | Default |
|---|---|---|---|
| `conversationId` | ObjectId | ✓ | |
| `userId` | ObjectId | ✓ | |
| `role` | `owner\|admin\|member` | | `member` |
| `roleRank` | Number (0/1/2) | | 2 |
| `searchKeys` | [String] lowercase name/username snapshot taken at join | | undefined |
| `mutedUntil` | Date \| null | | null |
| `addedBy` | ObjectId | | |
| `joinedAt` | Date | | now |

| Index | Why |
|---|---|
| `{conversationId, userId}` unique | Membership check on every route; idempotent upserts |
| `{conversationId, roleRank, joinedAt, _id}` | Roster order (owner, then admins, then members); heir lookup on owner leave |
| `{conversationId, searchKeys}` | Anchored-prefix member search (`?q=`) |
| `{conversationId, joinedAt, _id}` | Message info / ticks: members who joined at or before a message |
| `{userId}` | My conversations, unread counts, socket list-room joins |

**Note:** `searchKeys` is a snapshot. `refreshMemberSearchKeys(userId, user)` exists in the service, but this doc does not cover whether it is called when a profile is renamed.

### ChatReadCursor (`chatreadcursors`)

| Field | Type | Req | Default |
|---|---|---|---|
| `userId` | ObjectId | one of | |
| `guestId` | String | one of | | Signed-link guest key
| `externalUserName` | String | | | Guest display name (for "seen by"); not a key
| `conversationId` | ObjectId | ✓ | |
| `lastReadMessageId` | ObjectId | | |
| `lastReadAt` | Date | ✓ | now |

| Index | Why |
|---|---|
| `{conversationId, lastReadAt:-1}` | Read ticks and seen-by counts (`lastReadAt >= message.createdAt`) |
| `{conversationId, userId}` unique, partial `userId $exists` | One cursor per user |
| `{conversationId, guestId}` unique, partial `guestId $exists` | One cursor per guest |
| `{conversationId, externalUserName}` unique, partial | Kept; at most one guest per conversation |

Cursors only ever move forward. When a member is removed, their cursor is deleted in the same transaction.

### ConversationInvite (`conversationinvites`)

| Field | Type | Req | Default |
|---|---|---|---|
| `conversationId` | ObjectId | ✓ | |
| `token` | String (unique) | ✓ | |
| `createdBy` | ObjectId | ✓ | |
| `expiresAt` | Date\|null | | null (never) |
| `maxUses` | Number ≥1 \| null | | null (unlimited) |
| `usesCount` | Number | | 0 |
| `revoked` | Boolean | | false |

Indexes: `token` unique (lookup), `{conversationId, createdAt:-1}` (manage list). There is no TTL: expired invites are kept as an audit trail.

### ConversationJoinRequest (`conversationjoinrequests`)

| Field | Type | Req | Default |
|---|---|---|---|
| `conversationId`, `userId` | ObjectId | ✓ | |
| `status` | `pending\|approved\|rejected` | | `pending` |
| `message` | String ≤500 | | |
| `resolvedAt`, `resolvedBy` | Date, ObjectId | | |

| Index | Why |
|---|---|
| `{conversationId, status, createdAt:-1}` | Owner review list |
| `{conversationId, userId}` unique, partial `{status:'pending'}` | One pending request per user; old rows do not block a new request |
| `{userId, status}` | "Do I already have a request here?" |

### LongtextUpload (`longtextuploads`)

An upload session for messages longer than 1000 chars.

| Field | Type | Req | Notes |
|---|---|---|---|
| `uploadId` | String unique | ✓ | |
| `userId` | ObjectId | one of | JWT flow |
| `externalUserName` + `conversationId` | String + ObjectId | one of | Guest flow; `externalUserName` holds the guest's `guestId` (opaque owner key) |
| `text` | String ≤1000 | ✓ | The head (preview) |
| `createdAt` | Date | | now |

Indexes: **TTL** `{createdAt}` with a 1 h expiry, `{userId, uploadId}`, `{externalUserName, uploadId}`.

### MessageChunk (`messagechunks`)

| Field | Type | Req | Notes |
|---|---|---|---|
| `messageId` | ObjectId | | Set on complete |
| `uploadId` | String | | Cleared on complete |
| `index` | Number ≥0 | ✓ | |
| `content` | String 1..10 000 | ✓ | |
| `nextChunkId` | ObjectId | | Linked list |

Limits: preview 1,000 chars, chunk 1,00,000 chars, whole message 1,00,000 chars (`CHAT_MAX_CHARS`; completing a longer upload returns 400 `{reason:'too_long'}`, a longer plain text message 400 `text_too_long`). Billing: see the chat unit bands in `billing/chatUnits.ts`.

| Index | Why |
|---|---|
| `{messageId, index}` | Ordered fetch |
| `{uploadId, index}` unique, partial `uploadId $type string` | Idempotent re-send of a chunk |
| **TTL** `{createdAt}` 1 h, partial `uploadId $type string` | Removes orphaned in-flight chunks. Completed chunks have no `uploadId`, so they are kept forever |

---

## Support

### Issue (`issues`)

| Field | Type | Req | Default |
|---|---|---|---|
| `userId` | ObjectId | | |
| `isGuest` | Boolean | | false |
| `guestInfo` | `{name, email}` | | |
| `role` | `User\|TheatreOwner\|Guest` | ✓ | Set by the controller: `User` or `Guest`. `TheatreOwner` is never assigned |
| `category`, `title`, `description` | String | ✓ | |
| `status` | `OPEN\|IN_PROGRESS\|RESOLVED\|CLOSED` | | `OPEN` |
| `priority` | `LOW\|MEDIUM\|HIGH\|CRITICAL` | | `MEDIUM` |
| `guestLastReadAt` / `guestLastReadMessageId` | Date / ObjectId | | null | Guest ticket read position (guests have no IssueReadCursor) |
| `metadata` | `{linkedTheatreId, linkedMovieId, url, browser, timestamp}` | | |

Indexes: `{userId, status}`, `{userId, updatedAt:-1}` (user list), `{updatedAt:-1}` (admin list).

### IssueMessage (`issuemessages`)

Fields: `issueId`✓, `senderId`, `senderName`✓, `senderRole` (`User|TheatreOwner|Admin|Guest|System`; `System` = automatic notes such as "reopened by customer reply")✓, `text`✓, `attachments`, `replyTo`. Indexes: `{issueId, createdAt:-1, _id:-1}` and `{issueId, createdAt:1, _id:1}`, used for composite-cursor pages.

### IssueReadCursor (`issuereadcursors`)

Fields: `userId`✓, `issueId`✓, `lastReadMessageId`✓, `lastReadAt` (now). Index `{userId, issueId}` unique.

---

## Webhooks

### WebhookEndpoint (`webhookendpoints`)

| Field | Type | Req | Default |
|---|---|---|---|
| `ownerId` | ObjectId → User | ✓ | |
| `url` | String | ✓ | |
| `description` | String ≤200 | | |
| `events` | [enum of `WEBHOOK_EVENTS`] | ✓ | |
| `active` | Boolean | | true |
| `secretEnc` | String (`select:false`), AES-256-GCM `k1:<keyId>:iv.tag.ct` (base64) under `WEBHOOK_SECRET_KEY`; `keyId` names the key | ✓ | |
| `secretHint` | Last 4 chars | ✓ | |
| `consecutiveFailures` | Number | | 0 |
| `disabledReason`, `disabledAt`, `lastDeliveryAt`, `lastSuccessAt` | | | null |

Indexes: `{ownerId, createdAt:-1}` (my endpoints), `{events, active}` multikey (fan-out lookup per event).

### WebhookDelivery (`webhookdeliveries`)

Fields: `endpointId`, `ownerId`, `eventId` (UUID), `event`, `payload` (the exact JSON string sent), `status` (`pending|retrying|success|failed`), `attempts`, `responseStatus`, `responseBody` (≤1 KB), `error`, `durationMs`, `lastAttemptAt`, `deliveredAt`, `nextAttemptAt` (inline / no-Redis retry schedule, persisted so restarts keep retries).

| Index | Why |
|---|---|
| `{endpointId, eventId}` unique | Idempotent fan-out (a duplicate insert is skipped) |
| `{endpointId, createdAt:-1}` | Delivery log page |
| `{status, nextAttemptAt}` | Inline retry sweep |
| **TTL** `{createdAt}` 30 days | Retention |

### OutboxEvent (`outboxevents`)

Transactional outbox for webhook events. Fields: `_id` (UUID = webhook event id / `X-Webhook-Id`), `event`, `scope`, `data`, `status` (`pending|sent|failed`), `attempts`, `nextAttemptAt`, `lastError`, `sentAt`. Written in the same transaction as the domain change where one exists (message sends incl. longtext), otherwise right after the write. Indexes: `{status, nextAttemptAt}` (dispatcher sweep), TTL `{sentAt}` 7 days.

---

## Retention summary

| Data | Retention |
|---|---|
| Messages, conversations, participants, cursors, issues | Kept indefinitely. The code has no hard delete; message delete is soft |
| LongtextUpload | 1 h TTL |
| In-flight MessageChunk | 1 h TTL |
| WebhookDelivery | 30 d TTL. Also deleted when its endpoint is deleted |
| ConversationInvite / JoinRequest | Kept indefinitely |

## Migration notes

There is no migration or legacy-compatibility code. Deployments are expected to start from a truncated, freshly seeded database; the old embedded `Conversation.participants[]` array and the per-message `MessageRead` collection are not read or migrated anywhere (the startup backfill and the `2026-11-27` migration script were removed). Membership lives only in `ConversationParticipant`, read state only in `ChatReadCursor` / `IssueReadCursor`.
