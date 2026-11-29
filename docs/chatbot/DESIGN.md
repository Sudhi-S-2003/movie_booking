# Chatbot v2: design rationale

This note explains **why** the module is shaped the way it is. The reference material lives elsewhere:

- Overview, file map and workflows: [README.md](./README.md)
- Models and the definition schema: [data-model.md](./data-model.md)
- Endpoints: [rest-api.md](./rest-api.md)
- Socket events and the `BotPayload` contract: [realtime.md](./realtime.md)

## Research takeaways

| Product | Idea we adopt |
|---|---|
| Intercom (Fin / Custom Bots) | One bot per audience/channel; **draft vs live** with explicit Publish; handoff to a human/team is a first-class step; business hours change handoff copy. |
| ManyChat / Landbot | Visual canvas of **cards** (message, buttons, question, condition, action) connected by edges; buttons carry their own outgoing edge; quick-reply "capture into variable". |
| Tidio | Templates gallery to start (FAQ, lead capture…), a live **test chat** next to the canvas. |
| Dialogflow CX | Flows are separate graphs, "jump to flow" for reuse, a **session state** with parameters, explicit no-match → retry → fallback handling per question. |
| WhatsApp Business flows | Short, structured interactions; at most a few buttons per message; validated inputs (email, phone, date). |

We deliberately skip NLU/LLM intents. "Phrase" triggers use deterministic fuzzy matching (per-token edit distance), which is predictable, explainable in the editor, and costs nothing. `bot.ai.ts` is only a disabled placeholder hook (`CHATBOT_AI_DRAFT=1`).

## Key decisions

**One JSON definition, edges inside node data.** A bot is a single document (`settings`, `variables`, `triggers`, `flows`) validated by zod on every write. Edges are stored on the node (`next`, `buttons[].next`, `rules[].next`, `elseNext`, `onFail`, `onError`), so there is one source of truth; the canvas derives React Flow edges from it. Shape rules are in zod, graph rules (reachability, missing targets, silent cycles, unsafe patterns) in `engine/validate.ts`. Errors block publish; warnings only inform.

**Draft vs immutable versions.** Editing never affects live traffic. Autosave uses optimistic concurrency (`draftRevision`, 409 on stale writes) so two tabs cannot silently overwrite each other. Publishing snapshots the draft into `BotVersion n+1`; rollback just moves the `liveVersion` pointer. Running sessions keep the version they started on, and because versions are immutable the runtime caches them forever.

**A pure engine.** `engine/engine.ts` (`runTurn`) is a deterministic state machine with no DB access; the clock-dependent bits (business hours, system variables) and HTTP (`fetchJson`) are passed in through the context. The editor test run, the public preview and the live runtime call the same function, so what you test is what runs. A turn executes at most 25 nodes, which cuts off graphs that loop without asking for input.

**A bot only answers where it is bound.** Earlier designs inferred "the owner's bot answers the owner's chats". v2 replaces that with an explicit `BotBinding` per conversation (`dedicated` or `member` scope). Ordinary human↔human chats are never touched. API/widget conversations auto-bind because they are created *for* the owner's channel; at most one live bot per owner per channel (enforced on publish/resume) keeps that choice unambiguous.

**Never block the sender.** The runtime is called fire-and-forget after the user's message is committed and fanned out. Correctness under retries and multiple server nodes comes from an in-process queue per conversation, a short Mongo lease (`BotLock`), and an idempotency row per incoming message (`BotInbox`). Hot-path reads are cached (binding 15 s, live bot 10 s, versions forever); unmatched-input logging is buffered off the reply path.

**Replies are ordinary chat messages.** Bot replies go through the same post-send hook as human messages (`fromBot: true` prevents bots answering bots), so unread counts, list activity, webhooks and notifications behave identically. The structured `BotPayload` (`contentType: 'bot'`) carries blocks for rich rendering, plus a plain-text fallback in `text` for previews, notifications, webhooks and older clients. Answering is just sending the button label as a normal message, so typed answers and taps share one path, and no special endpoint is needed.

**Billing per reply.** The `chatbot` service is billed one unit per bot reply message, charged to the bot owner with an idempotency key per (incoming message, reply index), so retries never double-charge. If the owner cannot pay, the remaining replies are not sent. Simulations (test, preview) are free.

**No dead ends.** Every unmatched input gets options: "Did you mean…" suggestions, the main menu, or "Talk to a person". The wording alternates. Two misses offer to connect to the team, three hand over. Questions retry with "(n tries left)" and then offer Skip / Main menu / Talk to a person. After a run finishes the bot asks "Anything else?" (`settings.afterAnswer`). Built-in commands (`help`/`menu`, `restart`, `agent`/`human`) work in every bot unless `settings.builtins.enabled = false`.

**Quiet outside a session.** A run ends on End, "That's all", hand-over, or inactivity (`sessionTimeoutMinutes`). Outside a session the bot ignores unmatched input; only triggers, built-ins or the welcome start a run. The welcome runs in a dedicated conversation when there is no earlier run, when the bot was (re)attached, handed back or returned to after the last run (`binding.since`), or when the last run expired. A run that just finished stays quiet so flows don't loop. In groups (`member` scope) the bot speaks only when @mentioned, when answering its own open prompt, or on a trigger.

**Live handoff as conversation state.** Control (`bot` / `waiting` / `live`) lives on the binding, not on the session, because it is about the conversation rather than a bot run. Every transition posts a visible system message and emits one socket event to the conversation and one to the staff queue. In a "Chat with <bot>" thread the user is the only participant; the owner's chat list stays clean and agents join only on take-over or assign (and are muted, not removed, on hand-back so history stays visible). End users get chat-side endpoints behind the Chat service, without needing the Chatbot (builder) subscription.

**Safe API nodes.** API calls are https-only, SSRF-guarded (`assertPublicUrl`), never follow redirects, have a hard timeout and a 256 KB response cap. Secrets are encrypted at rest, only usable as `{{secret.NAME}}` in headers/body, and never returned by the API. Public previews run API nodes through the same guard but **without secrets** (`{{secret.*}}` renders empty), so a stranger can never steer a request that carries the owner's secrets.

## Data reset (no migration)

No backward compatibility was needed: all data was truncated and reseeded. The v1 collections (chatbots, chatbotkeywords, chatbottemplates, chatbotvariables, chatbotflows, chatbotmenus, chatbotformfields, chatbotsessions), their models, services, routes and UI were deleted (see [AUDIT.md](./AUDIT.md) for the v1 audit). The demo seed (`db/seed/steps/chatbots.ts`) creates published v2 bots from the starter templates. `Conversation.chatbotDisabled` remains in the chat model as an unused v1 leftover.

## Not in v1 of the contract

- No `card` block: the engine has no card node.
