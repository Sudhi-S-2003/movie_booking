/**
 * Bot message contract (v1) — client mirror of
 * server/src/modules/chatbot/bot.contract.ts. See docs/chatbot/DESIGN.md → "Bot message contract".
 *
 *   message.contentType === 'bot'
 *   message.text  → plain-text fallback (list previews, notifications)
 *   message.bot   → BotPayload (render from blocks)
 */
export type BotInputType = 'text' | 'number' | 'email' | 'phone' | 'date' | 'choice';

export type BotBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; alt?: string }
  | { type: 'file'; url: string; name?: string }
  | { type: 'buttons'; buttons: { id: string; label: string; kind: 'reply' | 'url'; url?: string }[] }
  | { type: 'quickReplies'; options: { id: string; label: string }[] }
  | { type: 'question'; variable: string; inputType: BotInputType; placeholder?: string }
  | { type: 'handoff'; target: 'ticket' | 'member' };

export interface BotPayload {
  v: 1;
  botId: string;
  turnId: string;
  blocks: BotBlock[];
  interactive?: { nodeId: string; state: 'open' | 'answered' | 'expired'; answer?: string };
  typingMs?: number;
}

/** Socket event on the conversation room (chat-messages namespace). */
export const BOT_MESSAGE_UPDATED = 'bot_message_updated';
export interface BotMessageUpdated {
  conversationId: string;
  messageId: string;
  interactive: NonNullable<BotPayload['interactive']>;
}
