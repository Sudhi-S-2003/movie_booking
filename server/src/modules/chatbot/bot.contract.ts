/**
 * Bot message contract (v1) — how a bot reply is stored on ChatMessage and
 * sent over sockets/webhooks. Mirrored for the client in
 * client/src/types/chatbot.ts. See docs/chatbot/DESIGN.md → "Bot message contract".
 *
 *   ChatMessage.contentType = 'bot'
 *   ChatMessage.text        = plain-text fallback (previews, notifications, webhooks, old clients)
 *   ChatMessage.bot         = BotPayload
 */
export type BotInputType = 'text' | 'number' | 'email' | 'phone' | 'date' | 'choice';

export type BotBlock =
  /** Plain text. Newlines preserved; URLs may be linkified; no markdown. Variables already substituted. */
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; alt?: string }
  | { type: 'file'; url: string; name?: string }
  /** Choice buttons. `reply` → tap sends `label` as a normal message; `url` → open link, sends nothing. */
  | { type: 'buttons'; buttons: { id: string; label: string; kind: 'reply' | 'url'; url?: string }[] }
  /** Suggested answers for a question (choice questions). Tap sends `label`. */
  | { type: 'quickReplies'; options: { id: string; label: string }[] }
  /** The bot is waiting for a typed answer; use for input hints (keyboard type, placeholder). */
  | { type: 'question'; variable: string; inputType: BotInputType; placeholder?: string }
  /** The conversation was handed to a person. */
  | { type: 'handoff'; target: 'ticket' | 'member' };

export interface BotPayload {
  v: 1;
  botId: string;
  /** Id of the user message that produced this reply (one turn may emit several bot messages). */
  turnId: string;
  blocks: BotBlock[];
  /** Present when the message expects an answer (buttons / question). */
  interactive?: {
    nodeId: string;
    /** open → the bot is waiting on this message; answered/expired → render buttons disabled. */
    state: 'open' | 'answered' | 'expired';
    answer?: string;
  };
  /** The "typing…" delay that preceded this message (informational). */
  typingMs?: number;
}

/** Socket event (conversation room) when an interactive message closes. */
export interface BotMessageUpdated {
  conversationId: string;
  messageId: string;
  interactive: NonNullable<BotPayload['interactive']>;
}
export const BOT_MESSAGE_UPDATED = 'bot_message_updated';
