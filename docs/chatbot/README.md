# Chatbot v2 — Overview

Internal developer documentation for the Chatbot v2 module. Everything here comes from the code in `server/src/modules/chatbot`, the chat send hook, and `client/src/features/chatbot` / `client/src/features/chat`. Where the code is ambiguous or surprising, the page says so in a **Note**.

| Doc | Covers |
|---|---|
| [data-model.md](./data-model.md) | Every Mongoose model (fields, defaults, enums, indexes, TTLs) and the bot definition JSON schema |
| [rest-api.md](./rest-api.md) | Every `/api/chatbots` and `/api/chatbot-preview` route, request/response shapes, errors |
| [realtime.md](./realtime.md) | Socket events the chatbot emits, rooms, and the `BotPayload` message contract |
| [DESIGN.md](./DESIGN.md) | Design rationale: why the module is shaped this way |
| [AUDIT.md](./AUDIT.md) | Historical audit of the deleted v1 chatbot (kept for reference) |

Related: [chat/README.md](../chat/README.md) (conversations, messages, fan-out, read cursors).

## What it is

A no-code, rule-based chatbot builder. An account owner builds a bot on a visual canvas (flows of typed nodes, keyword/pattern/phrase triggers, settings), tests it in a simulator, and publishes an immutable version. The published bot then answers inside **chat conversations** that are explicitly **bound** to it:

- a user's dedicated "Chat with <bot>" thread (conversation type `bot`),
- a 1:1 or group chat the owner attached the bot to,
- API / widget conversations, which auto-bind to the owner's live bot for that channel.

No NLU / LLM is used: matching is deterministic (see [DESIGN.md](./DESIGN.md)). A bot can hand a conversation to a person (live agent queue, optional support ticket) and get it back.

**Billing:** one `chatbot` service unit per bot reply message sent in a real conversation (`chargeUsage`, idempotency key `chatbot:reply:<messageId>:<index>`). Editor test runs and public preview links are free and send nothing. If the charge fails (e.g. insufficient funds) the remaining replies of that turn are not sent.

## Folder structure

### Server — `server/src/modules/chatbot/`

| File | Purpose |
|---|---|
| `chatbot.routes.ts` | Builder router (default export, behind `gate('chatbot')`) and `chatSideRouter` (Chat gate applied per route); both mounted at `/api/chatbots` in `app.ts` |
| `bot.controller.ts` | HTTP handlers + zod request schemas for both routers |
| `bot.service.ts` | CRUD, draft autosave, publish/rollback, pause/resume, test run, analytics, insights, secrets, FAQ import, binding list, `systemVars` |
| `bot.access.ts` | `canManageOwner` / `loadBot`: owner, staff, or reseller-ancestor may manage; others get 404 |
| `bot.preview.ts` | Public router at `/api/chatbot-preview`: signed, expiring draft preview tokens |
| `bot.runtime.ts` | Live runtime: binding lookup / auto-bind, per-conversation queue + Mongo lease, inbox dedupe, session resume, engine turn, billing, send, handoff; `startWelcome` |
| `bot.handoff.ts` | Conversation control state machine (bot / waiting / live), system messages, socket emits, tickets, staff queue, bind/unbind |
| `bot.conversations.ts` | "Chat with <bot>" (`startBotConversation`), `listAvailableBots`, `listAgents` |
| `bot.send.ts` | The only path bot replies enter a conversation; `toBotPayload`, typing events, `markReadByBot`, `closeInteractive` |
| `bot.contract.ts` | `BotPayload` / `BotBlock` message contract and `bot_message_updated` event |
| `bot.cache.ts` | `Lru` class; live-bot, bot-by-id and binding caches + invalidators |
| `bot.http.ts` | `fetchJson` for API nodes: https only, SSRF guard, no redirects, timeout, 256 KB cap |
| `bot.templates.ts` | Template gallery (`blank`, `faq`, `lead`, `booking`, `support`) and `buildTemplate` |
| `bot.ai.ts` | AI-draft placeholder; disabled unless `CHATBOT_AI_DRAFT=1`, returns a one-node echo flow |
| `definition.schema.ts` | zod schema of the bot definition (settings, variables, triggers, flows, 9 node types), `emptyDefinition` |
| `models/bot.model.ts` | `Bot`, `BotVersion`, `BotSession`, `BotInbox`, `BotLock`, `BotUnmatched`, `BotBinding` |
| `engine/engine.ts` | Pure, deterministic `runTurn` state machine; built-ins, menu, fallback/escalation, `isWithinBusinessHours` |
| `engine/match.ts` | `normalize`, keyword/pattern/phrase matching, priority ordering, compiled trigger index, suggestions |
| `engine/validate.ts` | Graph validation (`validateDefinition`): publish-blocking errors and warnings |
| `engine/faq.ts` | Rule-based FAQ text/CSV parser and `applyFaq` (one flow + one phrase trigger per entry) |
| `engine/template.ts` | `{{variable}}` / `{{secret.NAME}}` interpolation and the system variable list |

Outside the module:

| File | Role |
|---|---|
| `server/src/app.ts` | Mounts `chatSideRouter` (gate chat), builder router (gate chatbot), preview router (public) |
| `server/src/modules/chat/services/chatAction.service.ts` | `broadcastAndPostProcessMessage` calls `handleIncomingMessage` (fire-and-forget) for every non-bot message |
| `server/src/modules/chat/models/chat.model.ts` | Conversation type `bot`, ChatMessage `contentType: 'bot'` + `bot` field |
| `server/src/socket/events.ts` | Typed `bot_message_updated`, `conversation_control_changed`, `handoff_queue_changed`; rooms |
| `server/src/db/seed/steps/chatbots.ts` + `db/seed/data/chatbots.data.ts` | Seeds published demo bots from templates |

### Client

| File | Purpose |
|---|---|
| `client/src/features/chatbot/api.ts` | `chatbotApi`: builder + preview REST calls |
| `client/src/features/chatbot/types.ts` | Client mirror of the definition schema and API result types |
| `client/src/features/chatbot/nodes.ts` | Node palette metadata, outlets ("handles") of each node, connect/disconnect helpers |
| `client/src/features/chatbot/useBotEditor.ts` | Draft state with debounced autosave and revision-based concurrency; `flush()` |
| `client/src/features/chatbot/pages/BotsPage.tsx` | Bots list (route `chatbots`) |
| `client/src/features/chatbot/pages/BotEditorPage.tsx` | Editor (route `chatbots/:id`, lazy): canvas, inspector, test, settings, insights, versions |
| `client/src/features/chatbot/pages/BotPreviewPage.tsx` | Public preview page (route `/bot-preview/:token`) |
| `client/src/features/chatbot/components/FlowCanvas.tsx` | React Flow canvas, auto layout |
| `client/src/features/chatbot/components/FlowSidebar.tsx` | Flows list, start/trigger chips, step palette |
| `client/src/features/chatbot/components/NodeInspector.tsx` | Per-node property editor |
| `client/src/features/chatbot/components/SettingsPanel.tsx` | Profile, channels, welcome/fallback, hours, handoff, secrets, bound conversations |
| `client/src/features/chatbot/components/TestChat.tsx` | Simulator over `/test` (or the preview endpoint) |
| `client/src/features/chatbot/components/InsightsPanel.tsx` | Analytics + insights + unmatched questions |
| `client/src/features/chatbot/components/FaqImport.tsx` | Paste/upload FAQ → review → apply |
| `client/src/features/chatbot/components/VersionsDrawer.tsx` | Version history + rollback |
| `client/src/types/chatbot.ts` | Mirror of `bot.contract.ts` (`BotPayload`, `BOT_MESSAGE_UPDATED`) |
| `client/src/services/api/chatbotControl.api.ts` | Chat-side calls: control, handoffs, available bots, start conversation, agents, list/bind/unbind |
| `client/src/features/chat/components/panels/BotControlBar.tsx` | Status bar in a bot conversation (Bot / Waiting / Live + actions) |
| `client/src/features/chat/components/panels/ChatHeader.tsx` | Header ⋯ menu: take over, hand back, assign, add/remove bot, "Let my bot reply…" |
| `client/src/features/chat/components/panels/HeaderModals.tsx` | `ChatWithBotModal`, `AssignModal`, `AddBotModal`, `useAvailableBots` |
| `client/src/features/chat/components/panels/NewChatModal.tsx` | "Chat with a bot" button (shown when bots are available) |
| `client/src/features/chat/components/panels/HandoffQueue.tsx` | Staff queue list (waiting / live) |
| `client/src/features/chat/members/GroupBotPanel.tsx` | Pick/remove the bot of a group |
| `client/src/features/chat/components/hooks/useConversationControl.ts` | Control state + `conversation_control_changed` subscription |
| `client/src/features/chat/components/hooks/useHandoffQueue.ts` | Queue state; refetches on `handoff_queue_changed` |
| `client/src/features/chat/components/hooks/useChatMessages.ts` | Patches messages on `bot_message_updated` |
| `client/src/features/chat/components/ui/bubbles/bot/BotBubble.tsx` | Renders a `contentType: 'bot'` message from its blocks |
| `client/src/features/chat/components/ui/bubbles/bot/blocks/*.tsx` | `TextBlock`, `ImageBlock`, `FileBlock`, `ButtonsBlock`, `QuickReplies`, `HandoffNotice` |
| `client/src/features/chat/components/ui/bubbles/bot/questionHint.ts` | Composer input-mode hint for open questions; "is still answerable" rule |

## Architecture

```mermaid
flowchart LR
  subgraph Client
    ED[Bot editor<br/>features/chatbot]
    PV[Preview page<br/>/bot-preview/:token]
    CH[Chat UI<br/>BotBubble, BotControlBar,<br/>HandoffQueue]
  end
  subgraph API["API process"]
    BR[Builder router<br/>gate chat + chatbot]
    CR[chatSideRouter<br/>gate chat]
    PR[Preview router<br/>public]
    SVC[bot.service<br/>bot.handoff<br/>bot.conversations]
    ENG[engine/runTurn<br/>pure]
    RT[bot.runtime]
    SEND[bot.send]
    HOOK[chatAction.<br/>broadcastAndPostProcessMessage]
    BILL[billing.chargeUsage]
    IO[Socket.io]
  end
  DB[(MongoDB)]
  ED --> BR --> SVC
  PV --> PR --> ENG
  CH --> CR --> SVC
  SVC --> ENG
  SVC --> DB
  CH -- send message --> HOOK
  HOOK -- fire and forget --> RT
  RT --> ENG
  RT --> BILL
  RT --> SEND --> DB
  SEND --> HOOK
  SVC --> IO
  SEND --> IO
  HOOK --> IO --> CH
```

`engine/engine.ts` has no database access; the live runtime, the editor test run and the preview endpoint all call the same `runTurn`. Bot replies go back through the same post-send hook as human messages with `fromBot: true`, which skips the chatbot trigger (bots never answer bots).

## Workflows

### 1. Build → validate → publish → version / rollback

1. `POST /api/chatbots` `{ name, template? }` creates a `Bot` with `draft = buildTemplate(template ?? 'blank')`, `status: 'draft'`, `draftRevision: 0`.
2. The editor (`useBotEditor`) autosaves with `PUT /:id/draft { definition, revision }`. The write is `findOneAndUpdate({ _id, draftRevision: revision }, { $set: { draft }, $inc: { draftRevision: 1 } })`; a stale revision returns **409**. The response carries `validateDefinition` issues.
3. `POST /:id/validate` returns issues for the stored draft (zod parse + graph rules).
4. `POST /:id/publish { note? }`: parses the draft, runs `validateDefinition`; any `error` issue → **422 `VALIDATION_FAILED`** with `details.issues`. Then `assertChannelsFree` (no other live bot of the same owner on any enabled channel, else **409**), creates `BotVersion` `n+1`, sets `liveVersion = n+1`, `status = 'live'`, invalidates caches.
5. `GET /:id/versions` lists up to 100 versions (newest first) with `live` flag.
6. `POST /:id/versions/:version/rollback { restoreDraft? }` points `liveVersion` at that version (status `draft` becomes `live`; `paused` stays paused). With `restoreDraft: true` the version's definition is copied into the draft and `draftRevision` bumps.
7. `POST /:id/pause` → `paused` (or `draft` when never published). `POST /:id/resume` requires a `liveVersion` and free channels.

```mermaid
sequenceDiagram
  autonumber
  participant E as Editor
  participant A as /api/chatbots
  participant S as bot.service
  participant DB as MongoDB
  E->>A: POST / {name, template}
  A->>S: createBot → Bot{draft, revision 0}
  loop autosave
    E->>A: PUT /:id/draft {definition, revision}
    A->>DB: findOneAndUpdate({draftRevision: revision}) $inc
    A-->>E: {revision+1, issues} or 409
  end
  E->>A: POST /:id/publish {note}
  A->>S: validateDefinition (422 on errors)
  S->>DB: channel clash check (409)
  S->>DB: BotVersion.create(n+1); Bot.liveVersion=n+1, status=live
  S->>S: invalidateBotCache(ownerId)
  A-->>E: {version, issues, bot}
  E->>A: POST /:id/versions/:v/rollback {restoreDraft}
  A-->>E: {bot, draft}
```

### 2. A user message → runtime

1. A message is committed by the chat module; `broadcastAndPostProcessMessage` fans it out, then (unless `fromBot`) calls `handleIncomingMessage({ conversationId, messageId, text, senderId (null for guests), senderName, createdAt })` without awaiting. The sender never waits on the bot.
2. **Per-process queue:** turns for the same conversation are chained on an in-memory promise map.
3. **Binding lookup:** `getBinding(conversationId)` (15 s LRU, 1 indexed read on miss). If none, `autoBind` (see workflow 7). No binding → return (the 99% path).
4. **Cross-node lease:** `BotLock` upsert with `_id = conversationId`, 15 s lease; up to 40 retries on duplicate-key. Not acquired → the turn is dropped. Released in `finally`.
5. Messages from the bot owner or the assigned agent never trigger the bot. The bot snapshot is loaded (`liveBotById`, 10 s cache, only `status: 'live'`).
6. **Control:** if `binding.control !== 'bot'`, the bot stays silent except in `waiting`: "back to bot" words → `backToBot`; "Leave a message for the team" → creates a ticket once and acknowledges; after 10 min waiting one timeout offer (buttons); otherwise one "You're in the queue" notice.
7. **Group scope:** for `scope: 'member'` the bot detects an `@<bot name>` mention and strips it.
8. **Inbox dedupe:** `BotInbox.create({ _id: "<botId>:<messageId>" })`; duplicate key → return.
9. **Session resume / new-run rule:** latest `BotSession` for `{ botId, conversationKey }`. `firstContact` is true when there is no session, **or the session was created before `binding.since`** (bot was attached, handed back or returned to after the last run), or the session expired. An expired `active` session is marked `dropped`. The session is resumable only if not expired and (`active` or `awaiting`). `quiet` = member scope, not mentioned, and no awaiting prompt.
10. Definition for `session.version ?? bot.liveVersion` (cached forever per `botId:version`), owner user (30 s cache).
11. **Engine turn:** `runTurn(def, state, text, { firstContact (dedicated scope only), inSession, quiet, inHours, system vars, secrets, fetchJson })`.
12. Unmatched input is buffered to `BotUnmatched` (bulk insert every 2 s or 200 rows). If there are outputs, `markReadByBot` advances the **owner's** read cursor to the message and emits receipts.
13. `closeInteractive`: open interactive bot messages become `answered` (with the user's text) or `expired` and `bot_message_updated` is emitted.
14. **Per output:** `chargeUsage({ serviceKey: 'chatbot', units: 1, idempotencyKey: 'chatbot:reply:<messageId>:<i>' })` → on failure stop sending. Optional typing delay (`user_typing` / `user_stop_typing`, ≤ 3 s). `sendBotMessage` saves a `contentType: 'bot'` ChatMessage, bumps the conversation and goes through the post-send hook with `fromBot: true`.
15. **Persist the run:** update the resumed session (never downgrade `completed` to `active`; `$inc replies`), or drop/close it and create a new session when the turn started a new flow. Sessions get `expiresAt = now + sessionTimeoutMinutes` and `purgeAt = now + 90 d`.
16. **Handoff:** if the engine requested one and at least one reply was sent, `requestHuman` (ticket when target is `ticket` or outside business hours), then `queueNoticeSent = true`.

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant CA as chatAction (post-send hook)
  participant RT as bot.runtime
  participant DB as MongoDB
  participant EN as engine.runTurn
  participant BL as billing
  participant SD as bot.send
  participant IO as Socket.io
  U->>CA: message committed + fanned out
  CA-)RT: handleIncomingMessage (not awaited)
  RT->>DB: BotBinding (cache) / autoBind
  RT->>DB: BotLock lease (15 s)
  RT->>RT: skip owner/agent; control != bot → queue rules
  RT->>DB: BotInbox.create(botId:messageId) (dup → stop)
  RT->>DB: latest BotSession → resume / firstContact (binding.since)
  RT->>EN: runTurn(def, state, text, ctx)
  EN-->>RT: outputs, state, outcome, handoff?
  RT-)DB: markReadByBot (owner cursor) + receipts
  RT->>SD: closeInteractive → bot_message_updated
  loop each output
    RT->>BL: chargeUsage(chatbot, 1)
    RT->>IO: user_typing / user_stop_typing (delay)
    RT->>SD: sendBotMessage → ChatMessage{contentType bot}
    SD->>CA: broadcastAndPostProcessMessage(fromBot)
    CA->>IO: new_message, list activity, webhook
  end
  RT->>DB: BotSession update / create
  opt handoff and sent > 0
    RT->>DB: requestHuman → binding.control = waiting (+ ticket)
  end
  RT->>DB: release BotLock
```

### 3. Start "Chat with a bot"

1. `NewChatModal` shows "Chat with a bot" when `GET /api/chatbots/available` returns items (`useAvailableBots`).
2. `ChatWithBotModal` lists bots (search `q`) and calls `POST /api/chatbots/:id/conversations`.
3. Server: the bot must be `live` with `channels.inApp`, and the caller must be allowed (`canChatWith`: owner, bot owner in the caller's `ancestors`, or the owner is super admin/admin). The owner gets 400 ("use the test chat").
4. Idempotent: an existing `dedicated` binding `{ botId, userId }` whose conversation is active → `200 { conversationId, created: false }`.
5. Otherwise in one transaction: `Conversation { type: 'bot', title: bot name, avatarUrl, createdBy: caller, publicName: 'b-<hex>', participantCount: 1 }`, a single `ConversationParticipant` (caller, `owner`), and `BotBinding { scope: 'dedicated', control: 'bot', userId }`. Returns `201`.
6. After commit, `startWelcome` runs a turn with empty text and `messageId: 'welcome-<conversationId>'` → the welcome flow is sent (and billed as replies).

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant A as chatSideRouter
  participant DB as MongoDB
  participant RT as bot.runtime
  C->>A: GET /available?q=
  A-->>C: {items:[{botId,name,...}]}
  C->>A: POST /:botId/conversations
  A->>DB: Bot{live, inApp}; canChatWith
  alt existing dedicated binding
    A-->>C: 200 {conversationId, created:false}
  else new
    A->>DB: txn: Conversation(type bot) + Participant(caller) + BotBinding(dedicated)
    A-)RT: startWelcome (empty text)
    A-->>C: 201 {conversationId, created:true}
  end
```

### 4. Attach a bot to a group or 1:1 chat

1. Group: `GroupBotPanel` / `AddBotModal` lists the caller's live bots (`GET /api/chatbots?status=live`) and calls `POST /api/chatbots/:botId/bindings { conversationId }`. 1:1: the header item "Let my bot reply…" opens the same modal.
2. Server (`bindConversation`): conversation must exist and not be `system`; the bot owner must be a participant or the conversation creator; the caller must be the owner or manage the owner; in a group a member caller must be `owner`/`admin` unless they are the bot owner.
3. Upsert `BotBinding` (`scope: 'member'` for groups, `dedicated` otherwise); `control` and `since` are only set on insert. Returns `201 { conversationId, scope, control }`.
4. Remove: "Remove bot" / "Stop bot replies" calls `DELETE /:botId/bindings/:conversationId`.

Binding routes are on the builder router, so they need the chatbot service (see [rest-api.md](./rest-api.md#gates)).

### 5. Live handoff: bot → waiting → live → hand back

1. **bot → waiting:** the user taps "Talk to a person" (`POST /conversations/:id/request-human`) or the engine hands over (handoff node, built-in `agent`/`human`, escalation, `fallback.mode = 'handoff'`). Outside business hours (REST path) a support `Issue` is created (`category: 'chatbot'`, `ticket.created` webhook) and the offline message is posted as a system message. The runtime path creates a ticket when target is `ticket` or outside hours. Binding: `control: 'waiting'`, `requestedAt = since = now`, notice flags reset.
2. While waiting the bot only sends the queue notice / timeout offer, and handles "back to bot" (`POST /back-to-bot` does the same; **409** while `live`).
3. **waiting → live:** staff `POST /take-over` (assign to self) or `POST /assign { userId }` (target must be conversation staff). The agent is upserted as an `admin` participant (unmuted), `assignedTo` is set, system message "You're now chatting with <name>."
4. While `live` the bot is silent; the agent's own messages never trigger it.
5. **live/waiting → bot:** staff `POST /hand-back`: the agent stays a participant but is muted (`mutedUntil: 9999-12-31`), `since = now` (so the next user message greets again), system message "<agent> handed the chat back to <bot>."
6. Every transition emits `conversation_control_changed` (conversation room) and `handoff_queue_changed` (owner user room + `support:staff`).

```mermaid
sequenceDiagram
  autonumber
  participant U as End user
  participant ST as Staff
  participant A as chatSideRouter
  participant H as bot.handoff
  participant IO as Socket.io
  U->>A: POST /conversations/:id/request-human
  A->>H: requestHuman (+ ticket if offline)
  H-->>IO: conversation_control_changed{mode:waiting}, handoff_queue_changed
  ST->>A: GET /handoffs?status=waiting
  ST->>A: POST /conversations/:id/take-over
  H->>H: upsert participant(admin), assignedTo
  H-->>IO: control_changed{mode:live} + system msg
  ST->>A: POST /conversations/:id/hand-back
  H->>H: mute agent, since=now
  H-->>IO: control_changed{mode:bot} + system msg
```

### 6. Preview link

1. Builder: `POST /:id/preview-link { hours = 72 }` (1–168) → `201 { token, expiresAt }`. Token format: `<botId>.<expSeconds>.<hmac32>` with HMAC over `bot-preview:<id>:<exp>`.
2. The editor builds a link to `/bot-preview/:token` (`BotPreviewPage`, no login).
3. `GET /api/chatbot-preview/:token` → bot name, avatar, description. `POST /api/chatbot-preview/:token/test { input, state, firstContact }` runs the **current draft** through `runTurn`. Nothing is stored, sent or billed; the client keeps `state`.
4. API nodes do not run in previews (no `fetchJson`); they take their `onError` edge (or `next`). Invalid/expired tokens → 404.

### 7. Widget / API auto-bind

1. A message arrives in a conversation with no binding.
2. `autoBind` loads the conversation: must be active, `type: 'api'`, with `createdBy` (the API key owner).
3. Channel = `api` when the sender is a registered user (`senderId` set), `widget` when the sender is a guest (`senderId` null).
4. Finds the owner's bot with `status: 'live'` and `channels.<channel>: true` (cached 10 s per `owner:channel`). Publish/resume guarantee at most one per channel.
5. Upserts `BotBinding { scope: 'dedicated', control: 'bot', since: now }` and continues the normal turn.

## Billing summary

| Action | Charged? |
|---|---|
| Each engine reply message in a bound conversation (including the welcome flow) | 1 `chatbot` unit to the bot owner |
| Queue notice / timeout offer / "leave a message" acknowledgement in `waiting` mode | No (see note) |
| Editor `POST /:id/test` | No |
| `POST /api/chatbot-preview/:token/test` | No |
| System messages posted on control transitions | No |

A turn is charged **up front** in one idempotent charge (`chatbot:turn:<messageId>`, units = number of replies). If the charge fails (for example, no funds), the turn is all-or-nothing: nothing is sent, the session doesn't advance, no handoff happens, and a warning is logged. The queue notice, the timeout offer and the "Thanks — the team will reply…" message in `waiting` mode are **deliberately free**: they are platform notices, not bot answers.

The service catalog entry is `SERVICE_KEYS.CHATBOT` (`unitLabel: 'reply'`).
