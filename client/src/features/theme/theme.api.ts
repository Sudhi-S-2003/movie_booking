import { http } from '../../services/api/http.js';
import type { ThemeConfig, ThemeEditorState } from './theme.types.js';

type Envelope<T> = { data: T };
type EditorView = Omit<ThemeEditorState, 'ownerId' | 'defaults' | 'fonts'>;

const qs = (resellerId?: string) => (resellerId ? `?resellerId=${encodeURIComponent(resellerId)}` : '');

export const themeApi = {
  /** Published theme of the current portal (public). */
  published: async () => (await http.get<Envelope<ThemeConfig>>('/theme')).data,
  editor: async (resellerId?: string) => (await http.get<Envelope<ThemeEditorState>>(`/theme/editor${qs(resellerId)}`)).data,
  saveDraft: async (theme: ThemeConfig, version: number, resellerId?: string) =>
    (await http.put<Envelope<EditorView>>(`/theme/editor/draft${qs(resellerId)}`, { theme, version })).data,
  publish: async (resellerId?: string) => (await http.post<Envelope<EditorView>>(`/theme/editor/publish${qs(resellerId)}`)).data,
  reset: async (resellerId?: string) => (await http.post<Envelope<EditorView>>(`/theme/editor/reset${qs(resellerId)}`)).data,
  discard: async (resellerId?: string) => (await http.post<Envelope<EditorView>>(`/theme/editor/discard${qs(resellerId)}`)).data,
};
