import { http } from './http.js';
import type { ConversationControlPayload } from '../socket/events.js';

/**
 * Bot ↔ live-agent control for bot-bound conversations, the staff hand-off
 * queue, and conversation bindings. See docs/chatbot/DESIGN.md
 * ("Live agent handoff", "Where a bot answers"). Responses are `{ success, data }`.
 */
export type ConversationControl = ConversationControlPayload & {
  /** Server-computed: caller may take over / hand back / assign. */
  canManage?: boolean;
};

export interface AvailableBot { botId: string; name: string; avatarUrl: string; description: string; ownerName: string }

export interface BotAgent { userId: string; name: string; username: string; avatarUrl: string }

export interface HandoffItem extends ConversationControl {
  ownerId: string;
  botName: string;
  title: string;
  lastMessageText: string;
  lastMessageAt: string | null;
  ticketId?: string | null;
}

export interface BotSummary { id: string; name: string; avatarUrl: string; status: 'draft' | 'live' | 'paused' }

type D<T> = { data: T };
const base = '/chatbots';
const conv = (id: string) => `${base}/conversations/${encodeURIComponent(id)}`;

export const chatbotControlApi = {
  getControl: (conversationId: string) =>
    http.get<D<ConversationControl>>(`${conv(conversationId)}/control`).then((r) => r.data),
  requestHuman: (conversationId: string) =>
    http.post<D<ConversationControl>>(`${conv(conversationId)}/request-human`).then((r) => r.data),
  backToBot: (conversationId: string) =>
    http.post<D<ConversationControl>>(`${conv(conversationId)}/back-to-bot`).then((r) => r.data),
  takeOver: (conversationId: string) =>
    http.post<D<ConversationControl>>(`${conv(conversationId)}/take-over`).then((r) => r.data),
  assign: (conversationId: string, userId: string) =>
    http.post<D<ConversationControl>>(`${conv(conversationId)}/assign`, { userId }).then((r) => r.data),
  handBack: (conversationId: string) =>
    http.post<D<ConversationControl>>(`${conv(conversationId)}/hand-back`).then((r) => r.data),
  handoffs: (status: 'waiting' | 'live') =>
    http.get<D<{ items: HandoffItem[] }>>(`${base}/handoffs`, { params: { status } }).then((r) => r.data.items),

  /** Bots the caller may chat with (excludes their own). */
  available: (q = '') =>
    http.get<D<{ items: AvailableBot[] }>>(`${base}/available`, { params: { q } }).then((r) => r.data.items),
  /** Start (or reuse) a dedicated 1:1 conversation with a bot. */
  startConversation: (botId: string) =>
    http.post<D<{ conversationId: string; created: boolean }>>(`${base}/${encodeURIComponent(botId)}/conversations`).then((r) => r.data),
  /** Staff eligible for assignment on this bot. */
  agents: (botId: string, q = '') =>
    http.get<D<{ items: BotAgent[] }>>(`${base}/${encodeURIComponent(botId)}/agents`, { params: { q } }).then((r) => r.data.items),

  /** The account's bots (owner-scoped list). */
  listBots: (params: { status?: string; q?: string } = {}) =>
    http.get<D<{ items: BotSummary[] }>>(base, { params: { limit: 50, ...params } }).then((r) => r.data.items),
  bind: (botId: string, conversationId: string) =>
    http.post<D<{ conversationId: string; scope: string; control: string }>>(`${base}/${encodeURIComponent(botId)}/bindings`, { conversationId }).then((r) => r.data),
  unbind: (botId: string, conversationId: string) =>
    http.delete<D<{ deleted: boolean }>>(`${base}/${encodeURIComponent(botId)}/bindings/${encodeURIComponent(conversationId)}`).then((r) => r.data),
};
