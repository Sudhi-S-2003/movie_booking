import React from 'react';
import { Loader2, LogOut } from 'lucide-react';
import { SidebarItem } from './SidebarItem.js';
import { SidebarGroup } from './SidebarGroup.js';
import { SidebarBrand } from './SidebarBrand.js';

export interface SidebarNavItem {
  icon: React.ElementType;
  label: string;
  to: string;
  colorClass?: string;
}

export interface SidebarNavGroup {
  label: string;
  items: SidebarNavItem[];
}

export interface SidebarConfig {
  brand: {
    title: string;
    accent: string;
    accentColor?: string;
    subtitle?: string;
    iconName?: string;
    iconColor?: string;
  };
  groups: SidebarNavGroup[];
  bottomItems?: SidebarNavItem[];
  showLogout?: boolean;
  onLogout?: () => void;
  isLogoutLoading?: boolean;
  pillId?: string;
}

export const DashboardSidebar: React.FC<{ config: SidebarConfig }> = React.memo(({ config }) => {
  const pillId = config.pillId ?? 'dash-pill';

  return (
    <div className="flex flex-col h-full">
      <SidebarBrand {...(config.brand.subtitle ? { subtitle: config.brand.subtitle } : {})} />
      <nav aria-label="Dashboard" className="flex-1 space-y-6">
        {config.groups.map((group) => (
          <SidebarGroup key={group.label} label={group.label}>
            {group.items.map((item) => (
              <SidebarItem key={item.to} icon={item.icon} label={item.label} to={item.to} colorClass={item.colorClass} pillId={pillId} />
            ))}
          </SidebarGroup>
        ))}
      </nav>

      {(config.bottomItems?.length || config.showLogout) && (
        <div className="mt-6 space-y-0.5 border-t border-line pt-4">
          {config.bottomItems?.map((item) => (
            <SidebarItem key={item.to} icon={item.icon} label={item.label} to={item.to} colorClass={item.colorClass} pillId={pillId} />
          ))}
          {config.showLogout && config.onLogout && (
            <button
              onClick={config.onLogout}
              disabled={config.isLogoutLoading}
              className={`flex w-full items-center gap-3 rounded-ui px-3 py-2 text-sm text-muted transition-colors hover:bg-rose-500/10 hover:text-rose-400 ${
                config.isLogoutLoading ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              {config.isLogoutLoading ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}
              <span>{config.isLogoutLoading ? 'Signing out…' : 'Sign out'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
});

DashboardSidebar.displayName = 'DashboardSidebar';
