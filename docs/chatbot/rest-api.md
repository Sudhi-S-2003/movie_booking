# Chatbot v2 — REST API

Routes: `server/src/modules/chatbot/chatbot.routes.ts` (handlers and zod schemas in `bot.controller.ts`) and `server/src/modules/chatbot/bot.preview.ts`. Client wrappers: `client/src/features/chatbot/api.ts` and `client/src/services/api/chatbotControl.api.ts`.

## Conventions

- Success: `{ "success": true, "data": { ... } }` (via `ok()`); status 200 unless noted.
- Errors: `{ "success": false, "code", "message", "details"? }` — see [chat/rest-api.md](../chat/rest-api.md#response-envelopes). zod failures → `400 BAD_REQUEST` `"Validation failed"` with `details.fieldErrors`.
- Codes used here: `400 BAD_REQUEST`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `403 SERVICE_NOT_ENABLED`, `404 NOT_FOUND`, `409 CONFLICT`, `422 VALIDATION_FAILED`.
- All `/api/chatbots` routes require a signed-in user (`isAuthenticated`).

### Gates

`server/src/app.ts`:

```ts
app.use('/api/chatbots', gate(SERVICE_KEYS.CHAT), chatbotChatRoutes);   // chatSideRouter
app.use('/api/chatbots', gate(SERVICE_KEYS.CHATBOT), chatbotRoutes);    // builder router
app.use('/api/chatbot-preview', chatbotPreviewRoutes);                  // public
```

`gate(key)` = `optionalAuthenticate` + `requireService(key)` → `403 SERVICE_NOT_ENABLED` when the account cannot use the service.

The Chat gate is applied **per route** inside `chatSideRouter` (`[isAuthenticated, requireService('chat')]`), not as `app.use` middleware. Builder requests fall through to the builder router untouched, so builder routes need only the Chatbot service and chat-side routes need only Chat.

### Who may manage a bot (builder routes)

`loadBot` / `canManageOwner` (`bot.access.ts`): the bot owner, staff (super admin / admin), or a reseller whose subtree contains the owner. Anyone else, or an invalid id, → `404 "Bot not found"`.

### Serialized bot

Returned as `bot` by many builder routes (`serializeBot`):

```json
{
  "id": "665f1c2e9a1b2c3d4e5f6a7b",
  "ownerId": "665f00000000000000000001",
  "name": "Booking help",
  "description": "Guides customers through tickets.",
  "avatarUrl": "",
  "language": "en",
  "status": "live",
  "channels": { "inApp": true, "widget": false, "api": false },
  "liveVersion": 3,
  "draftRevision": 42,
  "secrets": [{ "name": "CRM_TOKEN", "hint": "9f2a" }],
  "createdAt": "2026-11-01T10:00:00.000Z",
  "updatedAt": "2026-11-20T08:30:00.000Z"
}
```

---

## Builder router (`gate('chatbot')`)

### GET `/api/chatbots/templates`

Template gallery. Response: `{ templates: [{ key, name, description }] }` with keys `blank`, `faq`, `lead`, `booking`, `support`.

### GET `/api/chatbots`

Query: `q?` (≤ 60, name regex, case-insensitive), `status?` (`draft|live|paused`), `ownerId?` (manage another owner's bots; invalid ids silently fall back to the caller), `page` (≥ 1, default 1), `limit` (1–50, default 24).

Response:
```json
{ "items": [{ "...serialized bot": "", "flowCount": 4, "triggerCount": 6 }], "total": 1, "page": 1, "pages": 1 }
```
Errors: `404 "Owner not found"` when the caller cannot manage `ownerId`.

### POST `/api/chatbots` → 201

Body: `{ name: string 1–60, description?: string ≤ 300, template?: 'blank'|'faq'|'lead'|'booking'|'support' }`. Owner = caller. Response: `{ bot }`.

### GET `/api/chatbots/:id`

Response: `{ bot, draft: BotDefinition, issues: Issue[] }` (`issues` is `[]` when the stored draft fails zod).

### PATCH `/api/chatbots/:id`

Body (strict, all optional): `name` (1–60), `description` (≤ 300), `avatarUrl` (URL ≤ 1000 or `''`), `language` (2–10), `channels: { inApp?, widget?, api? }`. Unknown keys → 400. Response `{ bot }`. Errors: `409` when enabling a channel on a live bot that clashes with another live bot of the owner.

### DELETE `/api/chatbots/:id`

Deletes the bot, its versions, sessions and bindings. Response `{ deleted: true }`.

### POST `/api/chatbots/:id/duplicate` → 201

Copies profile, channels and draft (`name + " (copy)"`, status `draft`). Secrets are copied only when the caller is the owner. Response `{ bot }`.

### PUT `/api/chatbots/:id/draft`

Body: `{ definition: BotDefinition, revision: int ≥ 0 }` (full zod definition schema). Response:
```json
{ "revision": 43, "issues": [{ "level": "warning", "code": "unreachable", "message": "...", "flowId": "welcome", "nodeId": "n7" }], "updatedAt": "2026-11-20T08:31:00.000Z" }
```
Errors: `409 "This bot was changed in another tab. Reload to get the latest draft."`.

### POST `/api/chatbots/:id/validate`

No body. Response `{ issues: Issue[] }`. A stored draft that fails zod surfaces as a zod error (the handler calls `definitionSchema.parse`).

### POST `/api/chatbots/:id/publish`

Body: `{ note?: string ≤ 200 }`. Response: `{ version: 4, issues: Issue[], bot }`.
Errors:
- `422 VALIDATION_FAILED` `"Fix the errors before publishing"`, `details: { issues }`.
- `409` `"<other bot>" is already live on <channel>. Pause it or turn that channel off first.`

### GET `/api/chatbots/:id/versions`

Response: `{ versions: [{ version, note, publishedBy, publishedAt, live }] }` (newest first, max 100).

### POST `/api/chatbots/:id/versions/:version/rollback`

Params: `version` int ≥ 1. Body: `{ restoreDraft?: boolean = false }`. Response `{ bot, draft }`. Errors: `404 "Version not found"`.

### POST `/api/chatbots/:id/pause` · POST `/api/chatbots/:id/resume`

No body. Response `{ bot }`. Pause → `paused` (or `draft` if never published). Resume errors: `409 "Publish the bot before turning it on"`, `409` channel clash.

### POST `/api/chatbots/:id/test`

Simulation; nothing is stored, sent or billed. API nodes **do** run (with the bot's secrets).

Body:
```json
{
  "source": "draft",
  "input": "refund",
  "state": { "flowId": null, "nodeId": null, "awaiting": false, "retries": 0, "vars": {}, "misses": 0, "lastFallback": 0 },
  "firstContact": false
}
```
`source`: `draft` (default) | `live`; `input` ≤ 1000 (default `''`); `state` nullable (`retries` −1..10, `vars` string→string ≤ 1000, `misses` 0..10, `lastFallback` 0..1).

Response (`TurnResult`):
```json
{
  "outputs": [{ "text": "What's your email?", "prompt": { "nodeId": "r1", "kind": "question", "variable": "email", "inputType": "email" } }],
  "state": { "flowId": "refund", "nodeId": "r1", "awaiting": true, "retries": 0, "vars": {}, "misses": 0 },
  "outcome": "awaiting",
  "trace": [{ "flowId": "refund", "nodeId": "r1" }],
  "triggerId": "t_refund",
  "startedFlowId": "refund"
}
```
Optional fields: `unmatched`, `handoff: { target, message }`. Output items: `{ text, mediaUrl?, mediaType?, buttons?: [{ id, label, url? }], delayMs?, prompt?, suggestions?: string[], handoff? }`. Errors: `409 "This bot has not been published yet"` for `source: live`.

### GET `/api/chatbots/:id/analytics`

Query `days` 1–365 (default 30). Response:
```json
{
  "days": 30, "runs": 120, "conversations": 85, "replies": 640,
  "completed": 70, "handoffs": 20, "dropped": 25, "active": 5, "completionRate": 75,
  "topTriggers": [{ "triggerId": "welcome", "count": 60 }],
  "dropoff": [{ "flowId": "refund", "nodeId": "r1", "count": 9 }],
  "daily": [{ "date": "2026-11-20", "runs": 7 }]
}
```
`completionRate` = (completed + handoff) / runs, percent with one decimal. **Note:** the client does not call this route directly; it uses `/insights`.

### GET `/api/chatbots/:id/insights`

Query `days` (default 30). Response: `{ analytics, unmatched: [{ text, count, lastAt }] (top 5), insights: [{ level: 'tip'|'warning'|'good', text, action?: { kind: 'create_answer', text } | { kind: 'open_node', flowId, nodeId } }] }`.

### POST `/api/chatbots/:id/faq/parse`

Body `{ text: string 1–200000 }`. Response `{ format: 'qa'|'csv'|'blocks'|'questions'|'none', entries: [{ question, answer, keywords }], skipped: string[] }`. Nothing is saved.

### POST `/api/chatbots/:id/faq/apply`

Body `{ entries: [{ question 1–200, answer 1–2000, keywords?: string[] ≤ 10 }] (1–200), revision }`. Adds one message flow + one `phrases` trigger (priority 5) per entry and saves the draft with revision check. Response `{ revision, issues, updatedAt, draft }`. Errors: `409` stale revision.

### POST `/api/chatbots/:id/preview-link` → 201

Body `{ hours?: int 1–168 = 72 }`. Response `{ token: "<botId>.<exp>.<sig>", expiresAt }`.

### POST `/api/chatbots/:id/ai-draft`

Body `{ description: string 1–2000 }`. Returns `403 SERVICE_NOT_ENABLED "AI drafting is not enabled"` unless env `CHATBOT_AI_DRAFT=1`; then returns a placeholder `{ flow }` with one message node echoing the description. Not called by the client.

### GET `/api/chatbots/:id/agents`

Query `q?` ≤ 40. People who may handle the bot's conversations: owner, owner's ancestors, super admins/admins, `support.manage` holders; active only; max 20, sorted by name. Response `{ items: [{ userId, name, username, avatarUrl }] }`.

### GET `/api/chatbots/:id/bindings`

Response `{ items: [{ conversationId, scope, control, createdAt }] }` (max 200, newest first).

### POST `/api/chatbots/:id/bindings` → 201

Body `{ conversationId: string ≤ 40 }`. Response `{ conversationId, scope: 'dedicated'|'member', control }`. Rules (`bindConversation`):
- `400 "Invalid conversation"`; `404 "Conversation not found"`; `400` for `system` conversations.
- `400 "The bot owner is not part of that conversation"` unless the owner is a participant or the conversation creator.
- `403` unless the caller is the owner or manages the owner; in a group, a caller who is a member but not `owner`/`admin` (and not the bot owner) gets 403.
- Re-binding replaces `botId` / `scope`, keeps `control` and `since`.

### DELETE `/api/chatbots/:id/bindings/:conversationId`

Deletes the binding only if it belongs to this bot. Response `{ deleted: true }` (also when nothing matched).

### PUT `/api/chatbots/:id/secrets/:name`

`name` must match `^[A-Z][A-Z0-9_]{0,39}$`. Body `{ value: string 1–2000 }`. Response `{ bot }` (secrets listed as `{ name, hint }` only). Max 20 secrets (oldest dropped).

### DELETE `/api/chatbots/:id/secrets/:name`

Response `{ bot }`.

---

## Chat-side router (`gate('chat')`)

### GET `/api/chatbots/available`

Query `q?` ≤ 60. Live, in-app bots owned by the caller's ancestors or by super admins/admins, excluding the caller's own; max 20 by name. Response `{ items: [{ botId, name, avatarUrl, description, ownerName }] }`.

### POST `/api/chatbots/:id/conversations` → 201 / 200

No body. Start or reuse the caller's dedicated `bot` conversation. Response `{ conversationId, created }`. Errors: `404 "Bot not found"` (not live, not in-app, or not visible), `400 "Use the test chat in the editor to talk to your own bot"`.

### Control routes

All return a `ConversationControl`:

```json
{
  "canManage": true,
  "conversationId": "6660aa...",
  "botId": "665f1c...",
  "mode": "live",
  "assignedTo": { "userId": "665f...", "name": "Priya", "avatarUrl": "" },
  "requestedAt": "2026-11-20T08:00:00.000Z",
  "since": "2026-11-20T08:05:00.000Z"
}
```

"Staff" = bot owner, anyone who `canManageOwner` (staff / reseller ancestor), or `support.manage`. "Participant" = has a `ConversationParticipant` row. No binding → `404 "Bot conversation not found"`. A participant calling a staff-only route → `403 "Only the team can do this"`; a stranger → 404.

| Method & path | Who | Effect / errors |
|---|---|---|
| `GET /api/chatbots/conversations/:conversationId/control` | participant or staff | current state |
| `POST /api/chatbots/conversations/:conversationId/request-human` | participant | `bot → waiting` (no-op if already waiting/live). Outside the live version's business hours: opens a ticket and posts `offlineMessage` as a system message |
| `POST /api/chatbots/conversations/:conversationId/back-to-bot` | participant or staff | `waiting → bot`; `409 "An agent is handling this chat"` while `live` |
| `POST /api/chatbots/conversations/:conversationId/take-over` | staff | `→ live`, assigned to caller (joins as `admin`) |
| `POST /api/chatbots/conversations/:conversationId/assign` | staff | body `{ userId }`; `400 "Invalid user"`, `400 "That person cannot handle this chat"`, `404 "User not found"` |
| `POST /api/chatbots/conversations/:conversationId/hand-back` | staff | `→ bot`; agent muted |

### GET `/api/chatbots/handoffs`

Query `status`: `waiting` (default) | `live`. Without `support.manage` only bindings where the caller is the bot owner are listed. Sorted by `requestedAt`, then `since`; max 100. Response:

```json
{ "items": [{
  "canManage": true, "conversationId": "6660aa...", "botId": "665f1c...", "mode": "waiting",
  "assignedTo": null, "requestedAt": "2026-11-20T08:00:00.000Z", "since": "2026-11-20T08:00:00.000Z",
  "ownerId": "665f00...", "botName": "Booking help", "title": "Booking help",
  "lastMessageText": "Talk to a person", "lastMessageAt": "2026-11-20T08:00:00.000Z", "ticketId": null
}] }
```

`canManage` is computed per row for the caller. Managers (staff or resellers) see every conversation on bots whose owner they can manage (`manageableOwners`), not just their own bots. Served by `{ ownerId, control, requestedAt }`.

---

## Preview router (public, `/api/chatbot-preview`)

No auth, no gate, no billing. Token: `<botId>.<expSeconds>.<sig>`, `sig` = first 32 hex chars of `hmacHex("bot-preview:<id>:<exp>")`. Bad, tampered or expired tokens → `404 "Preview not found"`.

### GET `/api/chatbot-preview/:token`

Response `{ bot: { name, avatarUrl, description } }`.

### POST `/api/chatbot-preview/:token/test`

Body `{ input?: string ≤ 1000 = '', state?: RunState | null, firstContact?: boolean = false }` (same state schema as `/test`). Runs the bot's **draft** with `user.name = 'Guest'`, `conversation.id = 'preview'`. API nodes run through the same guarded `fetchJson` as live, but `{{secret.*}}` renders empty (no owner secrets in public previews). Response: `TurnResult` (as `/test`).
