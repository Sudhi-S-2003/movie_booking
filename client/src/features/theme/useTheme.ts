import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { currentPortal } from '../tenancy/tenant.js';
import { themeApi } from './theme.api.js';
import { applyThemeToDocument } from './applyTheme.js';

export const publishedThemeKey = ['theme', 'published', currentPortal.code ?? 'default'] as const;

/** The current portal's published theme. */
export const usePublishedTheme = () =>
  useQuery({ queryKey: publishedThemeKey, queryFn: themeApi.published, staleTime: 5 * 60_000, retry: 1 });

/** Mount once near the root: keeps <html> styled with the portal's live theme. */
export const ThemeRuntime = () => {
  const { data } = usePublishedTheme();
  useEffect(() => {
    if (data) applyThemeToDocument(data);
  }, [data]);
  return null;
};
