# Chatbot system audit (v1)

Scope: `server/src/modules/chatbot/**`, the chat integration (`modules/chat`), billing touchpoints, the demo seed, and `client/src/features/chatbot/**`. Audited 2026-11-27 before the v2 rewrite.

## 1. What exists

### Server data (8 collections)

| Model | Stores | Notes |
|---|---|---|
| `Chatbot` | name, description, `userId` (owner), `type` (keyword-only, flow, menu, form), `isActive`, language, `welcomeTemplateId`, `fallbackTemplateId`, avatar | `type` locks a bot into a single interaction style. `welcomeTemplateId` is **never read** by the runtime. |
| `ChatbotKeyword` | keyword, matchType (exact, contains, startsWith, regex), priority, `sessionId`, templateId, isActive | `sessionId` is a free-text string that nothing reads (dead field). It is unique per bot+keyword. |
| `ChatbotTemplate` | headers[] / bodies[] / footers[] of `{key, value, order}`, `status` draft/published, `nextFlowStepId` | The only "message" primitive. `status` is ignored at runtime, so drafts are sent too. `nextFlowStepId` is only used as an "is this the end?" flag. |
| `ChatbotFlow` | one row per step: templateId, `previousStep.stepId`, `condition` (regex), order | A tree stored as parent pointers. The entry step is found by matching the keyword's **templateId**, which is fragile: two steps using one template are ambiguous. |
| `ChatbotMenu` | title/body/footer, `keywordId`, items[] → template / flow step / sub-menu | Parallel structure to flows. |
| `ChatbotFormField` | ordered fields with a type, validation regex/message, `submissionTemplateId` on any field | The submission template is read from the **last answered** field only. `required` is ignored. |
| `ChatbotVariable` | name, defaultValue, `required` | Global defaults only, no types. `required` is unused. |
| `ChatbotSession` | chatbotId, `sessionKey` (= conversationId), currentStepId, data Map, 30-min TTL | One session per conversation, but its unique index is `(chatbotId, sessionKey)` while lookups use `sessionKey` alone. |

### Server runtime (`chatbotTrigger.service.ts`, 780 lines)

- `chatAction.service.performSendMessage` calls `handleChatbotTrigger(conversationId, text, senderId, senderName)` fire-and-forget after every message. The message id is not passed.
- It runs only for `direct` and `api` conversations. The owner is the other participant (direct) or `createdBy` (api).
- The "stop bot" / "start bot" control-word detector (with negation handling) toggles `Conversation.chatbotDisabled`.
- If a session exists, a per-type state machine runs (flow, menu or form), each in a separate hand-written branch. With no session, keywords are matched across **all** active bots of the owner and the matched bot's type decides behaviour.
- The message-sending code is copy-pasted **6 times** (save ChatMessage, update conversation, emit socket). Only one copy emits list activity, and **none publishes the `message.created` webhook**, so bot replies are invisible to webhooks and to other members' conversation lists.

### API (`chatbot.routes.ts`, 35 endpoints)

There is CRUD for every sub-collection (keywords, templates, variables, flows, menus, form-fields). Payloads are not schema-validated (`req.body` goes straight to Mongoose). Ownership is owner-only (`chatbot.userId === user`): no staff or reseller access.

### Billing

- `/api/chatbots` sits behind `gate(SERVICE_KEYS.CHATBOT)` (entitlement check only).
- The catalog prices chatbot at ₹0.01 per **reply** (`unitLabel: 'reply'`), and the theme preview advertises "per reply".
- **The runtime never calls `chargeUsage`.** Bot replies are free in practice. The only chargeable part was the API gate (no units). v2 implements the advertised per-reply metering.

### Chat integration

- `ChatMessage.contentType = 'chatbot_template'` with a `chatbotTemplate {templateId, name, headers, bodies, footers}` payload, rendered by `client/src/features/chat/components/ui/bubbles/ChatbotTemplateBubble.tsx`. Forwarding excludes it (`chatForward.controller.ts`).
- `Conversation.chatbotDisabled` is the per-conversation kill switch.

### Client (`features/chatbot`, ~3,400 lines)

- `ChatbotList` and `ChatbotCreate`: list with type filter, then a create wizard that forces choosing a type.
- `ChatbotDetailLayout` has 7 tabs (Overview, Variables, Keywords, Templates, Flow builder, Menu builder, Form builder). Every tab is shown regardless of type, although only one builder works for a given type.
- It uses a zustand store plus ad-hoc `useEffect` fetching (no TanStack Query) and `any` everywhere. The Templates tab (694 lines) is a raw key/value editor for headers/bodies/footers.
- There is no test or preview: the only way to try a bot is to message yourself from another account.

## 2. Overlaps and conceptual problems

1. **Four bot types for one job.** Menus, forms and flows are three encodings of "send a message, wait for input, branch". The type choice is irreversible and hides features (a form bot can't show a menu).
2. **Templates as an indirection layer.** Every message must be created as a named template in another tab and then picked by id. Authors think in steps, not in reusable header/body/footer blobs.
3. **No draft/live separation.** Every edit goes live immediately, and a half-edited flow is served to real users.
4. **Welcome is unimplemented.** `welcomeTemplateId` is stored but never used.
5. **Ambiguous routing across bots.** Keywords from all active bots of an owner compete, and sessions are keyed by conversation, so the first bot to start a session wins.
6. **Graphs are never validated.** Missing templates, orphan steps and dangling sub-menus fail silently at runtime (session deleted, user gets nothing).

## 3. Bugs

| # | Where | Bug |
|---|---|---|
| B1 | trigger, flow branch | Steps without a condition are taken as a fallback even when a later conditional step matches: the loop `break`s only on a match but assigns the unconditional step on every iteration, so the last unconditional step wins. |
| B2 | trigger, flow end | The session ends when the template has no `nextFlowStepId`, while the next step is actually found via `previousStep`, so a flow ends early unless both are set consistently. |
| B3 | trigger, form | When `fields` changes mid-session the "current field" is recomputed from answered names, so a renamed field asks again. Validation for `phone`, `date` and `select` does nothing. |
| B4 | trigger | Menu items match by `order` number, not by display position, so duplicate or missing orders break numbering. |
| B5 | trigger | No idempotency: a retried send (socket reconnect) runs the bot twice. |
| B6 | trigger | A reply is sent even if the conversation becomes inactive in between, and errors are only logged. |
| B7 | trigger | Bot replies don't emit list activity (5 of 6 paths) or webhooks (all paths). |
| B8 | `compileText` | Runs one DB query (`ChatbotVariable.find`) **per text section** per reply. |
| B9 | `listChatbots` | Runs 5 count queries per bot (N+1). |
| B10 | `ChatbotSession` | Lookup by `sessionKey` alone isn't covered by an index prefix (`chatbotId` comes first), so it collection-scans. The comment claims the opposite. |
| B11 | `Chatbot.findOne({ userId, isActive })` | Takes the bot name/avatar for notifications from an arbitrary active bot. |

## 4. Security review

| Issue | Status |
|---|---|
| ReDoS in keyword regex, flow conditions and form validation | **Fixed earlier.** All go through `utils/safeRegex.util.ts` (length cap, nested-quantifier and back-reference rejection, input cap). Verified. |
| Mass assignment on update (`userId`, `chatbotId`, `$` operators) | **Fixed earlier** via `stripImmutable`. Verified for the update paths. **Create paths still spread `req.body`** (`new Chatbot({...data, userId})`, templates etc.), so a client can set `_id`, `createdAt` or arbitrary fields. Still open in v1. |
| **Regex injection in search** (`filter.name = { $regex: query.q }`) for bots, keywords and templates | **Open.** Unescaped user input goes to a Mongo regex, enabling expensive patterns server side and full-collection matching. |
| Unvalidated payloads (no zod) | **Open.** Arbitrary shapes stored in templates, menus and form fields, with no length caps (huge documents). |
| Tenant isolation | OK for owner-only access, but there is no staff or reseller path (inconsistent with the rest of the platform). |
| Cross-bot reference injection | **Open.** Menu items, flows and keywords accept any ObjectId as `templateId`/`subMenuId`. The runtime re-scopes by `chatbotId` for templates but not consistently (e.g. `ChatbotFlow.find` by `previousStep.stepId` is scoped, menus are scoped, OK). Low risk. |
| Hard-coded third-party avatar URL (unsplash) used as the default bot avatar | Cosmetic and privacy-light. Removed in v2. |

## 5. Dead code and leftovers

- `ChatbotKeyword.sessionId`, `ChatbotVariable.required`, `ChatbotFormField.required` and `ChatbotTemplate.status` are not read at runtime. `Chatbot.welcomeTemplateId` is never used.
- `ChatbotStepType.TRIGGER/FLOW` is written but never branched on.
- Client: `store/chatbotStore.ts` and `services/api/chatbot.api.ts` are used only by the chatbot feature. `constants/chatbot.constants.ts` is still used by the chat bubble (keep it).
- `server/scripts/migrations/chatbot-template-keys.mongosh.js` is a one-off for v1 template keys.

## 6. Data currently stored (what the migration must handle)

- Bots with `type` ∈ {keyword-only, flow, menu, form}, plus keywords, templates, flows, menus, form fields and variables, as described above.
- Sessions are ephemeral (30-min TTL) and are **not migrated**.
- The demo seed (`db/seed/data/chatbots.data.ts`) creates ~5 bots for `sudhi@developer.com`. It is replaced by v2 seed data.

## 7. Verdict

The v1 design can't be fixed incrementally: the core abstraction (bot type plus template indirection) is the problem. v2 replaces it with **one bot = triggers + flows (node graphs) + settings**, a draft/publish/version lifecycle, a single deterministic engine, and one send path. See `DESIGN.md`.
