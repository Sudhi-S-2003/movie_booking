import type { BotInputType, BotPayload } from '../../../../../../types/chatbot.js';
import type { ChatMessage } from '../../../types.js';

/** Composer adaptation for an open bot question (QuestionHint). */
export interface QuestionHint {
  inputType: BotInputType;
  placeholder: string;
  /** Maps to the contentEditable's inputMode (on-screen keyboard). */
  inputMode: 'text' | 'numeric' | 'email' | 'tel';
}

const DEFAULT_PLACEHOLDER: Record<BotInputType, string> = {
  text: 'Type your answer…',
  number: 'Enter a number…',
  email: 'Enter your email…',
  phone: 'Enter your phone number…',
  date: 'Pick or type a date (YYYY-MM-DD)…',
  choice: 'Choose an option or type it…',
};
const INPUT_MODE: Record<BotInputType, QuestionHint['inputMode']> = {
  text: 'text', number: 'numeric', email: 'email', phone: 'tel', date: 'text', choice: 'text',
};

/** Whether a bot message's interactive part is still answerable (open + not superseded by a newer human message). */
export const isBotOpen = (bot: BotPayload | undefined, superseded: boolean): boolean =>
  !!bot && (bot.interactive ? bot.interactive.state === 'open' : true) && !superseded;

/** Question hint from the latest message, if it is an open bot question. */
export const questionHintFor = (messages: ChatMessage[]): QuestionHint | null => {
  const last = messages[messages.length - 1];
  if (!last || last.contentType !== 'bot' || !last.bot) return null;
  if (last.bot.interactive && last.bot.interactive.state !== 'open') return null;
  const q = last.bot.blocks.find((b) => b.type === 'question');
  if (!q || q.type !== 'question') return null;
  return { inputType: q.inputType, placeholder: q.placeholder || DEFAULT_PLACEHOLDER[q.inputType], inputMode: INPUT_MODE[q.inputType] };
};
