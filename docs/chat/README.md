# Chat & Support Messaging — Overview

Internal developer documentation for the chat and support messaging system. Everything here comes from the code in `server/src` and `client/src/services/socket`. Where the code is ambiguous or inconsistent, the page says so in a **Note** or **Open question**.

| Doc | Covers |
|---|---|
| [authentication.md](./authentication.md) | JWT sessions, reseller portal (`X-Reseller`), API keys, signed guest links, public group links, invite tokens, support guest tokens, webhook signing, permission matrix |
| [data-model.md](./data-model.md) | Every Mongoose model, its indexes and why they exist, ER diagram, TTLs, migration |
| [rest-api.md](./rest-api.md) | Every REST route, with request and response shapes and errors |
| [webhooks.md](./webhooks.md) | Outbound webhooks for integrators: events, signing, retries |
| [realtime.md](./realtime.md) | Socket.io namespaces, events, auth, the client connection manager |
| [operations.md](./operations.md) | Env vars, worker, scaling, monitoring, limits, tests |

## What the system does

There are two separate messaging domains. They share patterns, but they do not share code or collections.

1. **Chat** (`server/src/modules/chat`, mounted at `/api/chat` and `/api/public/chat`)
   - Direct (1:1) and group conversations between registered users.
   - System conversations: one-way platform notifications created by `systemMessage.service.ts`. They are not exposed over HTTP.
   - API conversations: an integrator's API key creates a conversation with an external person (name and email). That person chats through a time-limited **signed link**.
   - Rich content types, long messages split into chunks, forwarding, read receipts, message info, per-member mute, group roles, invite links, join requests and public group pages.
   - Every message is **metered**: the Chat service is billed per token.
2. **Support** (`server/src/modules/support`, mounted at `/api/issues`)
   - Tickets ("issues") opened by users or by guests. Guests prove ownership with a per-ticket token.
   - Threaded replies and read cursors. Staff (permission `support.manage`) see all tickets.

Both domains publish **outbound webhooks** (`server/src/modules/webhooks`) and push **realtime** updates over Socket.io.

## Components

```mermaid
flowchart LR
  subgraph Client
    WEB[React web app]
    GUEST[Guest page<br/>signed link]
    INT[Integrator backend<br/>API key]
  end
  subgraph API["API process (server.ts / app.ts)"]
    REST[Express routes<br/>/api/chat, /api/public/chat,<br/>/api/issues, /api/webhooks/endpoints]
    SVC[Services<br/>participants, read cursors,<br/>longtext, fan-out, billing meter]
    PUB[webhook.publisher]
    IO[Socket.io server<br/>8 namespaces]
  end
  subgraph Worker["Worker process (worker.ts)"]
    WW[BullMQ webhook worker]
    NW[Notification worker]
  end
  DB[(MongoDB<br/>replica set)]
  R[(Redis)]
  RX[Integrator webhook<br/>receiver https]

  WEB -- REST + Bearer JWT --> REST
  GUEST -- REST + ?signature&expiresAt --> REST
  INT -- x-api-key / x-api-secret --> REST
  WEB <-- websocket --> IO
  GUEST <-- websocket --> IO
  REST --> SVC --> DB
  SVC --> IO
  SVC --> PUB
  PUB -- WebhookDelivery rows --> DB
  PUB -- enqueue job --> R
  IO <-- "@socket.io/redis-adapter" --> R
  R --> WW
  WW -- signed POST --> RX
  WW --> DB
  NW --> DB
```

**Note:** When Redis is not reachable, webhooks are delivered **inline** from the API process using in-memory timers, and Socket.io runs on a single node. See [operations.md](./operations.md).

## Key concepts

### Conversation types

The schema enum is `direct | group | system | api` (`chat.model.ts`). The code has no `guest` type. A "guest conversation" is an `api` conversation that an external user reaches through a signed link.

| Type | Created by | Members (`ConversationParticipant`) | Can users post? |
|---|---|---|---|
| `direct` | `POST /api/chat/conversations` `{type:'direct'}`. If one already exists for the same pair, it is returned. | Exactly 2. The creator is `owner`. | Yes |
| `group` | `POST /api/chat/conversations` `{type:'group', publicName}` | 2 up to `min(settings.maxMembers, CHAT_MAX_GROUP_MEMBERS)` | Yes. When `settings.onlyAdminsCanPost` is set, only the owner and admins can post. |
| `system` | `systemMessage.service.ts` (internal) | The recipient | No: `"Cannot reply to system conversations"` (403) |
| `api` | `POST /api/public/chat/conversation` (API key) | The API key owner (as `owner`). The guest is stored on `externalUser` and has **no** participant row. | Yes. The guest posts through the signed link and the owner posts through the normal API. |

### Roles

`owner | admin | member`, stored on `ConversationParticipant.role`. `roleRank` (0/1/2) mirrors the role so rosters can be sorted using an index. A group has one owner. If the owner leaves, ownership passes to the oldest admin, or to the oldest member if there is no admin. For the full permission matrix, see [authentication.md](./authentication.md#permission-matrix).

### Read cursors, unread counts and ticks

- Read state is a **cursor** per reader and conversation (`ChatReadCursor.lastReadAt` plus `lastReadMessageId`). The code keeps no per-message read rows. The legacy `messagereads` collection is dropped by the migration.
- A reader is either a user (`userId`) or a signed-link guest (`externalUserName`).
- **Unread count** = messages in the conversation with `senderId != me` and `createdAt > my lastReadAt`. Counting stops at 100, which the UI shows as "99+". At most 200 conversations are evaluated per call.
- **Read tick** = some *other* reader's `lastReadAt >= message.createdAt`. Group messages also carry `readCount` and `readByAll`, counting only members who joined at or before the message.
- Sending a message advances the sender's own cursor (`markSentMessageRead`).
- Support uses the same model with `IssueReadCursor`, but only for users. Guests on support tickets cannot mark messages read.

### Fan-out rooms

- `conv:<conversationId>` on `/chat-messages`: sockets that currently have the conversation open receive `new_message`, `receipts_update`, typing events and `message_deleted`.
- `clist:<conversationId>` on `/chat-list`: every online member joins one of these rooms per conversation when they connect. A new message causes **one** emit to this room (`conversation_updated` and `unread_changed {count:-1}`), not a loop over all members. See `chatFanout.service.ts`.
- `user:<id>` and `session:<id>`: personal events, and the rooms used to kick sockets on revocation.

### Billing and metering

| Touchpoint | Units | Billed account |
|---|---|---|
| Send message (user) | `tokensForText(text \|\| emoji)`, where 1 token is about 4 chars, minimum 1 | The sender |
| Send message (guest, signed link) | Same | `Conversation.createdBy` (the API key owner) |
| Longtext complete | `tokensForLength(head + all chunks)`, computed on the server | The sender (or the owner, for guests) |
| Forward | One normal send per target, plus one per note | The forwarder |
| Service gate | `/api/chat` requires the **Chat** service. `/api/issues` requires **Support**. The API key management routes require Chat. | — |

Metering runs inside the same Mongo transaction as the message insert. When the meter refuses, the client gets `402 INSUFFICIENT_FUNDS` or `403` and no message is written.

## Request lifecycle: send a message

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant MW as optionalAuthenticate + requireService(CHAT) + isAuthenticated
  participant H as chat.controller.sendMessage
  participant S as chatAction.service
  participant DB as MongoDB (txn)
  participant IO as Socket.io
  participant WH as webhook.publisher
  participant BOT as chatbotTrigger

  C->>MW: POST /api/chat/conversations/:id/messages (Bearer)
  MW->>H: req.user
  H->>DB: getMembership(conv, user)  (404 if none)
  H->>DB: Conversation {isActive:true}
  H->>H: postingRefusal (system / onlyAdminsCanPost → 403)
  H->>H: validateIncomingMessage (400 {reason})
  H->>S: saveAndEmitMessage
  S->>DB: BEGIN txn → meterUserById (402/403 written to res) → ChatMessage.create → Conversation.$set last*, $inc messageCount → COMMIT
  H->>S: broadcastAndPostProcessMessage
  S->>IO: /chat-messages conv:<id> new_message
  S->>IO: /chat-list clist:<id> unread_changed{-1} + conversation_updated
  S->>WH: publishWebhookEvent('message.created') (setImmediate, never throws)
  S->>DB: markSentMessageRead (fire-and-forget)
  S->>BOT: handleChatbotTrigger (fire-and-forget)
  H-->>C: 201 {success, message, billing:{cost,units,balance}}
```

**Note:** The longtext path (`POST /conversations/:id/messages/longtext`) does its own broadcast. It does **not** call `publishWebhookEvent('message.created')` or `handleChatbotTrigger`. See the suggested fixes in [operations.md](./operations.md#known-limits--risks).

**Chatbots:** the `handleChatbotTrigger` step above is now `handleIncomingMessage` in `modules/chatbot/bot.runtime.ts` (Chatbot v2). Bot-bound conversations, `contentType: 'bot'` messages and the handoff events are documented in [../chatbot/README.md](../chatbot/README.md).
