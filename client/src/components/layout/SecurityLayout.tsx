import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Shield, Fingerprint, Activity, ShieldCheck } from 'lucide-react';
import { SEO } from '../common/SEO.js';
import { PageHeader } from '../ui/index.js';
import { cn } from '../../utils/cn.js';

const TABS = [
  { to: '2fa', label: 'Two-step verification', icon: Shield },
  { to: 'pass-key', label: 'Passkeys', icon: Fingerprint },
  { to: 'sessions', label: 'Signed-in devices', icon: Activity },
];

/** Security area: page header, underline tabs, and the active tab's page. */
export const SecurityLayout: React.FC = () => (
  <div className="w-full">
    <SEO title="Security" description="Two-step verification, passkeys and signed-in devices." />
    <PageHeader
      icon={<ShieldCheck className="h-5 w-5" />}
      title="Security"
      description="Protect your account with two-step verification and passkeys, and review where you're signed in."
    />
    <nav aria-label="Security settings" className="no-scrollbar mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) => cn(
            'flex items-center gap-2 whitespace-nowrap border-b-2 px-3 pb-3 pt-1 text-sm transition-colors',
            isActive ? 'border-primary font-medium text-ink' : 'border-transparent text-muted hover:text-ink',
          )}
        >
          <Icon size={16} aria-hidden />
          {label}
        </NavLink>
      ))}
    </nav>
    <div className="rounded-card border border-line bg-surface p-5 sm:p-8">
      <Outlet />
    </div>
  </div>
);

export default SecurityLayout;
