import React from 'react';
import { BarChart3, Layout as LayoutIcon, Clock, Settings, LifeBuoy, MessageCircle, KeyRound, Puzzle, ShieldCheck, Bot, Ticket } from 'lucide-react';

import { AppDashboardLayout } from './AppDashboardLayout.js';
import { OwnerProvider } from '../features/movies/operations/context/OwnerContext.js';
import { DashboardSidebar, type SidebarConfig } from '../components/sidebar/index.js';

import { useLogout } from '../hooks/useLogout.js';
import { useAccount } from '../features/platform/useAccount.js';
import { platformNavGroups } from '../features/platform/navigation.js';

const PREFIX = '/owner';

const config: SidebarConfig = {
  brand: {
    title: 'OWNER',
    accent: 'HUB',
    accentColor: 'text-accent-pink',
    subtitle: 'Theatre console',
  },
  groups: [
    {
      label: 'Operations',
      items: [
        { icon: BarChart3, label: 'Dashboard', to: '/owner/overview', colorClass: 'text-accent-pink' },
        { icon: LayoutIcon, label: 'Seat layouts', to: '/owner/architecture', colorClass: 'text-accent-blue' },
        { icon: Clock, label: 'Showtimes', to: '/owner/timeline', colorClass: 'text-accent-purple' },
        { icon: Ticket, label: 'Box office', to: '/owner/box-office', colorClass: 'text-accent-pink' },
      ],
    },
    {
      label: 'Communication',
      items: [
        { icon: MessageCircle, label: 'Messages', to: '/owner/chat', colorClass: 'text-emerald-400' },
        { icon: Bot, label: 'Chatbots', to: '/owner/chatbots', colorClass: 'text-accent-pink' },
        { icon: LifeBuoy, label: 'Support', to: '/owner/support', colorClass: 'text-accent-blue' },
      ],
    },
    {
      label: 'Developer',
      items: [
        { icon: KeyRound, label: 'API Keys', to: '/owner/api-keys', colorClass: 'text-emerald-400' },
        { icon: Puzzle, label: 'Integrations', to: '/owner/integrations', colorClass: 'text-accent-purple' },
      ],
    },
    {
      label: 'Security',
      items: [
        { icon: ShieldCheck, label: 'Security', to: '/owner/security', colorClass: 'text-accent-pink' },
      ],
    },
  ],
  bottomItems: [
    { icon: Settings, label: 'Settings', to: '/owner/settings', colorClass: 'text-gray-400' },
  ],
  pillId: 'owner-pill',
};

export const OwnerLayout: React.FC = () => {
  const { logout, isLoading } = useLogout();

  const { data: account } = useAccount();
  const memoizedConfig = React.useMemo(() => ({
    ...config,
    groups: [...platformNavGroups(PREFIX, account), ...config.groups],
    showLogout: true,
    onLogout: logout,
    isLogoutLoading: isLoading
  }), [logout, isLoading, account]);

  return (
    <AppDashboardLayout
      sidebar={<DashboardSidebar config={memoizedConfig} />}
      wrapper={OwnerProvider}
    />
  );
};
