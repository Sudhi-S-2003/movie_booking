import { http } from '../../services/api/http.js';
import type { Analytics, Bot, BotDefinition, FaqEntry, Insight, Issue, RunState, TemplateKey, TurnResult, Version } from './types.js';

type D<T> = { data: T };
const base = '/chatbots';

export const chatbotApi = {
  list: (params: { q?: string; status?: string; page?: number }) =>
    http.get<D<{ items: Bot[]; total: number; page: number; pages: number }>>(base, { params }).then((r) => r.data),
  create: (body: { name: string; template: TemplateKey }) => http.post<D<{ bot: Bot }>>(base, body).then((r) => r.data.bot),
  get: (id: string) => http.get<D<{ bot: Bot; draft: BotDefinition; issues: Issue[] }>>(`${base}/${id}`).then((r) => r.data),
  update: (id: string, body: Partial<Pick<Bot, 'name' | 'description' | 'avatarUrl' | 'language'>> & { channels?: Partial<Bot['channels']> }) =>
    http.patch<D<{ bot: Bot }>>(`${base}/${id}`, body).then((r) => r.data.bot),
  remove: (id: string) => http.delete<D<unknown>>(`${base}/${id}`),
  duplicate: (id: string) => http.post<D<{ bot: Bot }>>(`${base}/${id}/duplicate`).then((r) => r.data.bot),
  saveDraft: (id: string, definition: BotDefinition, revision: number) =>
    http.put<D<{ revision: number; issues: Issue[]; updatedAt: string }>>(`${base}/${id}/draft`, { definition, revision }).then((r) => r.data),
  validate: (id: string) => http.post<D<{ issues: Issue[] }>>(`${base}/${id}/validate`).then((r) => r.data.issues),
  publish: (id: string, note?: string) => http.post<D<{ version: number; bot: Bot }>>(`${base}/${id}/publish`, note ? { note } : {}).then((r) => r.data),
  versions: (id: string) => http.get<D<{ versions: Version[] }>>(`${base}/${id}/versions`).then((r) => r.data.versions),
  rollback: (id: string, version: number, restoreDraft: boolean) =>
    http.post<D<{ bot: Bot; draft: BotDefinition }>>(`${base}/${id}/versions/${version}/rollback`, { restoreDraft }).then((r) => r.data),
  pause: (id: string) => http.post<D<{ bot: Bot }>>(`${base}/${id}/pause`).then((r) => r.data.bot),
  resume: (id: string) => http.post<D<{ bot: Bot }>>(`${base}/${id}/resume`).then((r) => r.data.bot),
  test: (id: string, body: { input: string; state: RunState | null; firstContact: boolean; source?: 'draft' | 'live' }) =>
    http.post<D<TurnResult>>(`${base}/${id}/test`, body).then((r) => r.data),
  insights: (id: string, days: number) =>
    http.get<D<{ analytics: Analytics; unmatched: { text: string; count: number; lastAt: string }[]; insights: Insight[] }>>(`${base}/${id}/insights`, { params: { days } }).then((r) => r.data),
  faqParse: (id: string, text: string) =>
    http.post<D<{ format: string; entries: FaqEntry[]; skipped: string[] }>>(`${base}/${id}/faq/parse`, { text }).then((r) => r.data),
  faqApply: (id: string, entries: FaqEntry[], revision: number) =>
    http.post<D<{ revision: number; issues: Issue[]; draft: BotDefinition }>>(`${base}/${id}/faq/apply`, { entries, revision }).then((r) => r.data),
  previewLink: (id: string, hours = 72) => http.post<D<{ token: string; expiresAt: string }>>(`${base}/${id}/preview-link`, { hours }).then((r) => r.data),
  setSecret: (id: string, name: string, value: string) => http.put<D<{ bot: Bot }>>(`${base}/${id}/secrets/${name}`, { value }).then((r) => r.data.bot),
  deleteSecret: (id: string, name: string) => http.delete<D<{ bot: Bot }>>(`${base}/${id}/secrets/${name}`).then((r) => r.data.bot),
  // Public preview (signed link; no login).
  previewInfo: (token: string) => http.get<D<{ bot: { name: string; avatarUrl: string; description: string } }>>(`/chatbot-preview/${token}`).then((r) => r.data.bot),
  previewTest: (token: string, body: { input: string; state: RunState | null; firstContact: boolean }) =>
    http.post<D<TurnResult>>(`/chatbot-preview/${token}/test`, body).then((r) => r.data),
  // Conversations the bot serves.
  bindings: (id: string) => http.get<D<{ items: { conversationId: string; scope: string; control: string; createdAt: string }[] }>>(`${base}/${id}/bindings`).then((r) => r.data.items),
  bind: (id: string, conversationId: string) => http.post<D<unknown>>(`${base}/${id}/bindings`, { conversationId }),
  unbind: (id: string, conversationId: string) => http.delete<D<unknown>>(`${base}/${id}/bindings/${conversationId}`),
};

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
