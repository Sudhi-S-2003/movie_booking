import { useQuery } from '@tanstack/react-query';
import { http } from '../../services/api/http.js';
import { SITE_CONFIG } from '../../config/site.config.js';
import { currentPortal } from './tenant.js';
import { usePublishedTheme } from '../theme/useTheme.js';

export interface TenantInfo {
  code: string;
  name: string;
  isDefault: boolean;
}

/** The reseller portal the API resolved for this page (from X-Reseller). */
export const useTenant = () =>
  useQuery({
    queryKey: ['tenant', currentPortal.code ?? 'default'],
    queryFn: async () => (await http.get<{ data: TenantInfo | null }>('/tenant')).data,
    staleTime: 5 * 60_000,
  });

/**
 * Brand shown in headers and the tab title: the site name from the portal's
 * published theme, else the reseller's brand name, else the platform's.
 */
export const useBrandName = (): string => {
  const { data } = useTenant();
  const { data: theme } = usePublishedTheme();
  if (theme?.brand.siteName) return theme.brand.siteName;
  return data && !data.isDefault ? data.name : SITE_CONFIG.name;
};

/** Logo URL from the portal's published theme ('' when none is set). */
export const useBrandLogo = (): string => usePublishedTheme().data?.brand.logo ?? '';
