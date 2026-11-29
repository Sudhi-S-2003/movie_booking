import React from 'react';
import { Link, Outlet } from 'react-router-dom';
import { HelpCircle } from 'lucide-react';
import { DashboardLayout } from './DashboardLayout.js';
import { NotificationSetup } from '../components/notifications/NotificationSetup.js';
import { BalanceBadge } from '../features/billing/BalanceBadge.js';
import { usePresence } from '../hooks/usePresence.js';
import { useAuthStore } from '../store/authStore.js';
import { dashboardPrefix } from '../features/platform/useAccount.js';
import { BrandMark } from '../components/sidebar/BrandMark.js';

interface AppDashboardLayoutProps {
  sidebar: React.ReactNode;
  wrapper?: React.ComponentType<{ children: React.ReactNode }>;
}

/**
 * Shared dashboard shell for every role: sidebar, header (wallet balance,
 * notifications, help) and the routed page.
 */
export const AppDashboardLayout: React.FC<AppDashboardLayoutProps> = ({ sidebar, wrapper: Wrapper }) => {
  usePresence();
  const role = useAuthStore((s) => s.user?.role);
  const supportPath = role === 'super_admin' || role === 'admin' ? '/admin/issues' : `${dashboardPrefix(role)}/support`;

  const content = (
    <DashboardLayout
      sidebar={sidebar}
      mobileBrand={<BrandMark compact />}
      headerActions={
        <>
          <BalanceBadge />
          <NotificationSetup />
          <Link
            to={supportPath}
            aria-label="Help and support"
            title="Help and support"
            className="flex h-9 w-9 items-center justify-center rounded-ui text-muted transition-colors hover:bg-ink/10 hover:text-ink"
          >
            <HelpCircle size={18} aria-hidden />
          </Link>
        </>
      }
    >
      <Outlet />
    </DashboardLayout>
  );

  return Wrapper ? <Wrapper>{content}</Wrapper> : content;
};
