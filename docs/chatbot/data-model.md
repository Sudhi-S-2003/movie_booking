# Chatbot v2 — Data model

Source: `server/src/modules/chatbot/models/bot.model.ts` and `server/src/modules/chatbot/definition.schema.ts`. Collection names are Mongoose defaults (lower-cased plural of the model name).

```mermaid
erDiagram
  User ||--o{ Bot : owns
  Bot ||--o{ BotVersion : "published as"
  Bot ||--o{ BotSession : "runs"
  Bot ||--o{ BotBinding : "serves"
  BotBinding ||--|| Conversation : "_id = conversationId"
  BotSession }o--|| Conversation : "conversationKey"
  Bot ||--o{ BotUnmatched : "logs"
  Conversation ||--o| BotLock : "_id = conversationId"
```

## Bot (`bots`)

The editable bot. `timestamps: true`, `minimize: false`.

| Field | Type | Default / rules |
|---|---|---|
| `ownerId` | ObjectId → User | required |
| `name` | String | required, trimmed, max 60 |
| `description` | String | `''`, max 300 |
| `avatarUrl` | String | `''` |
| `language` | String | `'en'` |
| `status` | `'draft' \| 'live' \| 'paused'` | `'draft'` (draft = never published, or paused before first publish) |
| `channels.inApp` | Boolean | `true` |
| `channels.widget` | Boolean | `false` |
| `channels.api` | Boolean | `false` |
| `draft` | Mixed (`BotDefinition`) | required; zod-validated on every write |
| `draftRevision` | Number | `0`; optimistic concurrency for autosave |
| `liveVersion` | Number \| null | `null`; the `BotVersion.version` used at runtime |
| `secrets` | `[{ name, valueEnc, hint }]` (no `_id`) | `[]`; `valueEnc` is encrypted with `webhook.signer.encryptSecret`; `hint` = last 4 chars; max 20 kept; never returned by the API (only `name`, `hint`) |
| `createdAt`, `updatedAt` | Date | timestamps |

Indexes:
- `{ ownerId: 1, updatedAt: -1 }` — bots list.
- `{ ownerId: 1, status: 1 }` — runtime live-bot lookup, channel-clash check, available bots.

Invariant (enforced in code, not by an index): an owner has at most one `live` bot per enabled channel (`assertChannelsFree` on publish, resume, rollback, channel changes of a live bot, and in the seed).

## BotVersion (`botversions`)

Immutable published snapshot. `minimize: false`.

| Field | Type | Default |
|---|---|---|
| `botId` | ObjectId → Bot | required |
| `version` | Number | required (1, 2, …) |
| `definition` | Mixed (`BotDefinition`) | required |
| `note` | String | `''`, max 200 |
| `publishedBy` | ObjectId → User | required |
| `publishedAt` | Date | `Date.now` |

Index: `{ botId: 1, version: -1 }` **unique**.

## BotSession (`botsessions`)

One run of the bot in a conversation; also the analytics record. `timestamps: true`, `minimize: false`.

| Field | Type | Default / meaning |
|---|---|---|
| `botId` | ObjectId → Bot | required |
| `version` | Number | required; version the run uses (resumed runs keep it after a new publish) |
| `conversationKey` | String | required; the conversation id |
| `triggerId` | String | `''`; trigger id, or `welcome` / `menu` / `restart` / `fallback` |
| `startFlowId` | String | `''` |
| `flowId`, `nodeId` | String \| null | current position |
| `lastFlowId`, `lastNodeId` | String \| null | last executed node (drop-off point) |
| `awaiting` | Boolean | `false`; waiting on a question/buttons/menu prompt |
| `retries` | Number | `0`; `-1` = question out of tries, recovery buttons shown |
| `vars` | Mixed (`Record<string,string>`) | `{}` |
| `status` | `'active' \| 'completed' \| 'handoff' \| 'dropped'` | `'active'` |
| `replies` | Number | `0`; bot messages sent in this run |
| `misses` | Number | `0`; consecutive not-understood replies |
| `lastFallback` | Number \| null | `null`; which fallback wording was used last (0/1) |
| `expiresAt` | Date | required; `now + settings.sessionTimeoutMinutes` after every turn |
| `purgeAt` | Date | required; `createdAt + 90 days` |

Outcome → status mapping (runtime): `awaiting`→active, `fallback`→active, `completed`→completed, `idle`→completed, `handoff`→handoff, `step_limit`→dropped. An `active` run whose `expiresAt` has passed is treated as `dropped` (in analytics, and saved as such when the next message arrives).

Indexes:
- `{ botId: 1, conversationKey: 1, createdAt: -1 }` — latest run of a conversation.
- `{ botId: 1, createdAt: -1 }` — analytics.
- `{ purgeAt: 1 }` TTL `expireAfterSeconds: 0` — runs kept 90 days.

## BotInbox (`botinboxes`)

Per-incoming-message idempotency.

| Field | Type | Notes |
|---|---|---|
| `_id` | String | `"<botId>:<messageId>"` |
| `createdAt` | Date | `Date.now` |

Index: `{ createdAt: 1 }` TTL 24 h.

## BotLock (`botlocks`)

Cross-node per-conversation lease that serialises turns.

| Field | Type | Notes |
|---|---|---|
| `_id` | String | conversation id |
| `holder` | String | random ObjectId hex per turn |
| `expiresAt` | Date | now + 15 s |

Index: `{ expiresAt: 1 }` TTL 60 s (cleanup; the runtime treats `expiresAt < now` as free).

## BotUnmatched (`botunmatcheds`)

Messages no trigger matched (powers "add an answer" insights). Bulk-inserted from an in-memory buffer.

| Field | Type | Notes |
|---|---|---|
| `botId` | ObjectId | required |
| `text` | String | required, first 300 chars |
| `conversationKey` | String | |
| `createdAt` | Date | `Date.now` |

Indexes: `{ botId: 1, createdAt: -1 }`; `{ createdAt: 1 }` TTL 90 days. Deleted with the bot (as are its sessions and bindings).

## BotBinding (`botbindings`)

Which bot serves a conversation and who controls it. A bot replies **only** in bound conversations. `timestamps: true`.

| Field | Type | Default / meaning |
|---|---|---|
| `_id` | String | conversation id |
| `botId` | ObjectId → Bot | required |
| `ownerId` | ObjectId → User | required (bot owner) |
| `userId` | ObjectId → User \| null | `null`; end user of a "Chat with <bot>" conversation |
| `scope` | `'dedicated' \| 'member'` | `'dedicated'`; `member` = group, answers only when @mentioned, to its own prompts, or on triggers |
| `control` | `'bot' \| 'waiting' \| 'live'` | `'bot'` |
| `assignedTo` | Mixed `{ userId, name, avatarUrl }` \| null | `null` |
| `requestedAt` | Date \| null | `null`; set on entering `waiting` |
| `since` | Date | `Date.now`; start of current mode / binding. Sessions older than `since` cause a fresh greeting |
| `queueNoticeSent` | Boolean | `false` |
| `timeoutOffered` | Boolean | `false` |
| `ticketId` | String \| null | `null`; support Issue id |
| `createdBy` | ObjectId → User \| null | `null` |
| `createdAt`, `updatedAt` | Date | timestamps |

Indexes:
- `{ ownerId: 1, control: 1, requestedAt: 1 }` — owner's queue.
- `{ control: 1, requestedAt: 1 }` — `support.manage` queue across owners.
- `{ botId: 1, createdAt: -1 }` — bot's connected conversations; delete with bot.
- `{ botId: 1, userId: 1 }` partial (`userId` is an ObjectId) — idempotent "Chat with <bot>".

## Related chat-model fields

From `server/src/modules/chat/models/chat.model.ts`:
- `Conversation.type` includes `'bot'` (a user's dedicated thread; the user is the only participant).
- `ChatMessage.contentType` includes `'bot'`; `ChatMessage.bot` (Mixed) holds the `BotPayload` (see [realtime.md](./realtime.md#bot-message-contract)).

## Caches (in-process, per node)

| Cache | Key → value | Size / TTL | Invalidated by |
|---|---|---|---|
| `liveBotCache` | `ownerId:channel` → live bot or null | 5000 / 10 s | any bot write of that owner |
| `botByIdCache` | `botId` → live bot or null | 5000 / 10 s | cleared on any bot write |
| `bindingCache` | `conversationId` → binding or null | 20000 / 15 s | binding writes |
| `versionCache` (runtime) | `botId:version` → definition | 500 / forever | immutable |
| `ownerCache` (runtime) | `ownerId` → User doc | 5000 / 30 s | — |

Other nodes see changes after the TTL.

---

## Bot definition schema

One JSON document (`Bot.draft`, `BotVersion.definition`). zod checks shape; `engine/validate.ts` checks the graph.

```ts
{
  settings: Settings,
  variables: Variable[],   // max 100
  triggers: Trigger[],     // max 500
  flows: Flow[],           // max 300
}
```

Common rules: ids match `^[A-Za-z0-9_-]+$`, 1–40 chars. Variable keys match `^[a-z][a-z0-9_]{0,39}$`. Edges live inside node data (`next`, `buttons[].next`, `rules[].next`, `elseNext`, `onFail`, `onError`) and point at node ids in the **same flow**; `jump` crosses flows.

### Settings

| Field | Type | Notes |
|---|---|---|
| `welcomeFlowId` | string? | Run on first contact (dedicated scope) and on `restart` |
| `fallback.mode` | `message \| flow \| handoff \| none` | What unmatched input does |
| `fallback.message` | string ≤ 1000 | |
| `fallback.flowId` | string? | For `mode: 'flow'` |
| `businessHours.enabled` | boolean | |
| `businessHours.timezone` | string ≤ 60 | IANA zone; falls back to UTC on error |
| `businessHours.days` | `[{ day 0–6, start "HH:MM", end "HH:MM" }]` ≤ 14 | `start` inclusive, `end` exclusive |
| `businessHours.offlineMessage` | string ≤ 1000 | Replaces handoff text out of hours |
| `handoff.target` | `ticket \| member` | Default for handoff nodes |
| `handoff.message` | string ≤ 1000 | |
| `sessionTimeoutMinutes` | int 5–1440 | |
| `afterAnswer` | `{ enabled, prompt ≤300, goodbye ≤300, flowId? }`? | "Anything else?" menu after a run |
| `builtins` | `{ enabled }`? | Built-in commands; on unless `enabled === false` |

### Variables

`{ key, type: 'text'|'number'|'boolean'|'date', default?: string ≤ 500 }`. Defaults seed each new run's `vars`. System variables (read-only, `{{...}}`): `user.name`, `user.email`, `conversation.id`, `bot.name`, `time.now` (UTC HH:MM), `date.today` (UTC YYYY-MM-DD). `{{secret.NAME}}` is resolved only in API node header values and body. `user.email` is the registered sender's email (cached 30 s); guests get `''`.

### Triggers

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `type` | `keyword \| pattern \| phrases` | |
| `match` | `exact \| contains \| startsWith`? | keyword only; default `contains` (whole-word) |
| `values` | string[] ≤ 50, each 1–200 | pattern values must pass `isSafePattern` |
| `flowId` | string | flow to start |
| `priority` | int 0–100 | higher first; ties: keyword > pattern > phrases, then authoring order |
| `enabled` | boolean | |

`phrases` = every phrase token (> 2 chars or containing a digit) appears in the input within an edit distance of 0 (< 4 chars), 1 (4–7) or 2 (≥ 8).

### Flow

`{ id, name (1–60), startNodeId, nodes: Node[] ≤ 200 }`. Node: `{ id, type, position: { x, y }, data }`.

### Node types

| type | `data` fields | Waits? |
|---|---|---|
| `message` | `text` ≤ 2000, `mediaUrl?` ≤ 1000, `mediaType?: image\|file`, `delayMs?` 0–3000, `next?` | no |
| `buttons` | `text`, `buttons: [{ id, label ≤ 40, next?, url? }]` ≤ 10, `saveAs?` (var key), `next?` (taken on any non-button reply) | yes |
| `question` | `text`, `variable` (var key or `''`), `validation: text\|number\|email\|phone\|date\|choice`, `choices?` ≤ 20, `retries` 0–5, `errorText` ≤ 500, `next?`, `onFail?` | yes |
| `condition` | `rules: [{ id, variable, op: eq\|neq\|contains\|gt\|lt\|exists\|not_exists, value ≤ 200, next? }]` ≤ 10, `elseNext?` | no |
| `set` | `assignments: [{ variable, value ≤ 500 }]` ≤ 20, `next?` | no |
| `api` | `method: GET\|POST`, `url` ≤ 1000, `headers: [{ key, value }]` ≤ 10, `body?` ≤ 4000, `timeoutMs` 500–8000, `map: [{ variable, path }]` ≤ 20, `next?`, `onError?` | no |
| `handoff` | `message` ≤ 1000, `target?: ticket\|member` | ends run |
| `jump` | `flowId` | no |
| `end` | `message?` ≤ 1000, `offerMenu?` (default true) | ends run |

Answer normalisation for `question`: number strips commas; email lower-cased; phone keeps digits (7–15, optional `+`); date accepts `YYYY-MM-DD` or `D/M/YYYY` (also `.`/`-`) → `YYYY-MM-DD`; choice accepts the 1-based index or the label. `api.map.path` reads `a.b[0].c` from the JSON response. Each turn executes at most 25 nodes (`step_limit`).

### Validation codes (`engine/validate.ts`)

Errors (block publish): `api_https`, `bad_url`, `duplicate_flow`, `duplicate_node`, `duplicate_trigger`, `duplicate_variable`, `empty_button`, `empty_flow`, `empty_message`, `empty_trigger`, `missing_flow`, `missing_start`, `missing_target`, `no_buttons`, `no_choices`, `no_entry`, `no_rules`, `no_variable`, `silent_cycle`, `unsafe_pattern`.

Warnings: `business_hours`, `dead_button`, `handoff_member`, `self_jump`, `unknown_variable`, `unreachable`, `trigger_conflict`, `trigger_shadowed`.

Issue shape: `{ level: 'error'|'warning', code, message, flowId?, nodeId?, triggerId? }`.

### Example definition

```json
{
  "settings": {
    "welcomeFlowId": "welcome",
    "fallback": { "mode": "message", "message": "Sorry, I didn't get that — choose an option or type \"help\"." },
    "businessHours": { "enabled": true, "timezone": "Asia/Kolkata", "days": [{ "day": 1, "start": "09:00", "end": "18:00" }], "offlineMessage": "We're offline right now." },
    "handoff": { "target": "ticket", "message": "Connecting you with our team." },
    "sessionTimeoutMinutes": 30,
    "afterAnswer": { "enabled": true, "prompt": "Anything else I can help with?", "goodbye": "Glad I could help!" }
  },
  "variables": [{ "key": "email", "type": "text" }],
  "triggers": [
    { "id": "t_refund", "type": "phrases", "values": ["refund my ticket"], "flowId": "refund", "priority": 10, "enabled": true }
  ],
  "flows": [
    { "id": "welcome", "name": "Welcome", "startNodeId": "w1", "nodes": [
      { "id": "w1", "type": "buttons", "position": { "x": 0, "y": 0 }, "data": {
        "text": "Hi {{user.name}}! How can I help?",
        "buttons": [{ "id": "b1", "label": "Refund", "next": "w2" }, { "id": "b2", "label": "Website", "url": "https://example.com" }] } },
      { "id": "w2", "type": "jump", "position": { "x": 0, "y": 120 }, "data": { "flowId": "refund" } }
    ] },
    { "id": "refund", "name": "Refund", "startNodeId": "r1", "nodes": [
      { "id": "r1", "type": "question", "position": { "x": 0, "y": 0 }, "data": {
        "text": "What's your email?", "variable": "email", "validation": "email", "retries": 2, "errorText": "That doesn't look like an email.", "next": "r2" } },
      { "id": "r2", "type": "handoff", "position": { "x": 0, "y": 120 }, "data": { "message": "Thanks! Passing you to the team." } }
    ] }
  ]
}
```

`emptyDefinition()` and `buildTemplate(key)` (`bot.templates.ts`) produce valid starting documents.
