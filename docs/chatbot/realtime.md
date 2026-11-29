# Chatbot v2 — Realtime and message contract

The chatbot adds no namespace or client→server event of its own. It emits on existing Socket.io namespaces (see [chat/realtime.md](../chat/realtime.md)) and stores replies as ordinary `ChatMessage`s. Event names and payloads are typed in `server/src/socket/events.ts` (`ServerToClientEvents`, `ConversationControlPayload`) and mirrored in `client/src/services/socket/events.ts` (which types `conversation_control_changed` and `handoff_queue_changed`; `bot_message_updated` is typed via `client/src/types/chatbot.ts`).

## Rooms used

| Room | Namespace | Helper |
|---|---|---|
| `conv:<conversationId>` | chat-messages | `rooms.conversation(id)` |
| `user:<userId>` | chat-list | `rooms.user(id)` |
| `support:staff` | support-list | `rooms.supportStaff` |

## Events emitted by the chatbot

| Event | Namespace → room | Emitted by | When |
|---|---|---|---|
| `new_message` (+ list activity, `message.created` webhook) | chat-messages → `conv:<id>` (and the chat-list fan-out) | `bot.send.sendBotMessage` via `broadcastAndPostProcessMessage(..., { fromBot: true })` | every bot reply; system messages of handoff transitions |
| `user_typing` | chat-messages → `conv:<id>` | `emitBotTyping` | before a reply with `delayMs` |
| `user_stop_typing` | chat-messages → `conv:<id>` | `emitBotTyping` | after the delay |
| `receipts_update` | chat-messages → `conv:<id>` | `markReadByBot` → `emitChatReceipts` | after a turn with outputs (owner's cursor advanced) |
| `bot_message_updated` | chat-messages → `conv:<id>` | `closeInteractive` | an open interactive bot message was answered or superseded |
| `conversation_control_changed` | chat-messages → `conv:<id>` | `bot.handoff` `update()` | every control transition |
| `handoff_queue_changed` | chat-list → `user:<ownerId>` and support-list → `support:staff` | `bot.handoff` `update()` | every control transition |

Handoff ticket creation also calls `emitSupportActivity(issue)` (support module) and publishes the `ticket.created` webhook with `source: 'chatbot'`.

### Payloads

```ts
// user_typing / user_stop_typing (bot)
{ conversationId: string; userId: null; name: string /* bot name */ }
{ conversationId: string; userId: null }

// bot_message_updated
interface BotMessageUpdated {
  conversationId: string;
  messageId: string;
  interactive: { nodeId: string; state: 'open' | 'answered' | 'expired'; answer?: string /* ≤ 200 chars */ };
}

// conversation_control_changed
interface ConversationControlPayload {
  conversationId: string;
  botId: string;
  mode: 'bot' | 'waiting' | 'live';
  assignedTo: { userId: string; name: string; avatarUrl: string } | null;
  requestedAt: string | null; // ISO
  since: string;              // ISO
}

// handoff_queue_changed
type HandoffQueueChanged = ConversationControlPayload & { ownerId: string };
```

Socket control payloads carry no `canManage` (it is per-user; REST responses include it). Note: the server's `toControl` does include `canManage: false` in the emitted object at runtime, although the typed payload omits it — clients should ignore it.

Example `conversation_control_changed`:
```json
{ "canManage": false, "conversationId": "6660aa...", "botId": "665f1c...", "mode": "waiting", "assignedTo": null, "requestedAt": "2026-11-20T08:00:00.000Z", "since": "2026-11-20T08:00:00.000Z" }
```

### Client consumers

| Event | Consumer |
|---|---|
| `conversation_control_changed` | `useConversationControl` (header, `BotControlBar`) |
| `handoff_queue_changed` | `useHandoffQueue` (debounced refetch of `GET /handoffs`), on both `chatListSocket` and `supportListSocket` |
| `bot_message_updated` | `useChatMessages` patches `message.bot.interactive` in place |

## Bot message contract

Source of truth: `server/src/modules/chatbot/bot.contract.ts`; client mirror `client/src/types/chatbot.ts`.

A bot reply is a `ChatMessage` with:

| Field | Value |
|---|---|
| `contentType` | `'bot'` |
| `senderId` | not set; `senderName` / `senderAvatarUrl` = bot profile |
| `text` | plain-text fallback ≤ 4000: text + numbered options (`1. Label — url`), or `"Attachment"` / `"…"` |
| `attachments` | `[mediaUrl]` when the output has media |
| `isSystem` | `false` |
| `bot` | `BotPayload` |

The conversation's `lastMessageText` gets the first 200 chars and `lastMessageSender` the bot name. Replies are delayed until `Date.now() > triggering message createdAt` so they sort after it.

```ts
interface BotPayload {
  v: 1;
  botId: string;
  turnId: string;          // id of the user message that produced it ('' or 'welcome-<conv>' for some sends)
  blocks: BotBlock[];      // render in order
  interactive?: { nodeId: string; state: 'open' | 'answered' | 'expired'; answer?: string };
  typingMs?: number;
}

type BotBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; alt?: string }
  | { type: 'file'; url: string; name?: string }
  | { type: 'buttons'; buttons: { id: string; label: string; kind: 'reply' | 'url'; url?: string }[] }
  | { type: 'quickReplies'; options: { id: string; label: string }[] }
  | { type: 'question'; variable: string; inputType: 'text'|'number'|'email'|'phone'|'date'|'choice'; placeholder?: string }
  | { type: 'handoff'; target: 'ticket' | 'member' };
```

How `toBotPayload` builds blocks from an engine output (in this order): media → `image`/`file`; `text`; buttons → `buttons` (or `quickReplies` for choice questions); "Did you mean" suggestions → `quickReplies` (ids `s0`, `s1`, …); question prompt → `question`; handoff → `handoff`. `interactive` is set (`state: 'open'`) when the output has a prompt; `nodeId` can be an engine pseudo-node such as `__menu`, `__escalate` or `__waiting`.

Example:
```json
{
  "contentType": "bot",
  "text": "How can I help?\n\n1. Find showtimes\n2. Refund a booking\n3. Back to menu",
  "bot": {
    "v": 1, "botId": "665f1c...", "turnId": "6660ab...",
    "blocks": [
      { "type": "text", "text": "How can I help?" },
      { "type": "buttons", "buttons": [
        { "id": "b1", "label": "Find showtimes", "kind": "reply" },
        { "id": "b2", "label": "Refund a booking", "kind": "reply" },
        { "id": "__back", "label": "Back to menu", "kind": "reply" }
      ] }
    ],
    "interactive": { "nodeId": "m2", "state": "open" }
  }
}
```

### Answering

- A `reply` button or quick reply sends a normal chat message whose text is the `label` (`BotBubble` → `onReply(label)`). The engine accepts the label (normalised, case-insensitive) or its 1-based number.
- A `url` button opens the link and sends nothing.
- A `question` block is only an input hint (`questionHint.ts` maps it to the composer's input mode).
- `closeInteractive` runs on the next turn that answered a prompt or emitted a new one: all open bot messages in the conversation get `state: 'answered'` (with `answer`) or `'expired'` in the DB, then `bot_message_updated` per message. Clients also treat a bot message as no longer answerable when a newer human message exists after it (`questionHint.ts`).

### Thread system messages (handoff)

`postSystemMessage` creates `{ contentType: 'system', isSystem: true, senderName: 'System' }` and fans out with `fromBot: true`:
- take over / assign: "You're now chatting with <name>."
- hand back: "<name> handed the chat back to <bot>."
- back to bot: "You're chatting with <bot> again."
- request-human outside hours: the bot's `businessHours.offlineMessage`.
