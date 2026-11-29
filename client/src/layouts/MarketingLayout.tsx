import React from 'react';
import { Link, Outlet } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Navbar } from '../components/layout/Navbar.js';
import { useBrandName } from '../features/tenancy/useTenant.js';
import { usePublishedTheme } from '../features/theme/useTheme.js';
import { SITE_CONFIG } from '../config/site.config.js';
import { cn } from '../utils/cn.js';

interface MarketingLayoutProps {
  children?: React.ReactNode;
}

/** Footer styled by the portal theme (simple / columns / minimal). */
const SiteFooter = () => {
  const brand = useBrandName();
  const { data: theme } = usePublishedTheme();
  const style = theme?.appearance.footerStyle ?? 'simple';
  const links = [{ to: '/pricing', label: 'Pricing' }, { to: '/movies', label: 'Movies' }, { to: '/login', label: 'Sign in' }];

  return (
    <footer className={cn('mt-24 bg-footer text-sm text-muted', style !== 'minimal' && 'border-t border-line')}>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        {style === 'columns' ? (
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            <div className="col-span-2 sm:col-span-2">
              <p className="font-semibold text-ink">{brand}</p>
              <p className="mt-1 max-w-sm">{theme?.brand.tagline}</p>
            </div>
            <div className="space-y-2">
              <p className="font-medium text-ink">Explore</p>
              {links.map((l) => <Link key={l.to} to={l.to} className="block hover:text-ink">{l.label}</Link>)}
            </div>
            <div className="space-y-2">
              <p className="font-medium text-ink">Account</p>
              <Link to="/register" className="block hover:text-ink">Create account</Link>
              <Link to="/login" className="block hover:text-ink">Sign in</Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span>© {SITE_CONFIG.year} {brand}</span>
            {style === 'simple' && (
              <nav className="flex flex-wrap gap-5" aria-label="Footer">
                {links.map((l) => <Link key={l.to} to={l.to} className="hover:text-ink">{l.label}</Link>)}
              </nav>
            )}
          </div>
        )}
      </div>
    </footer>
  );
};

export const MarketingLayout: React.FC<MarketingLayoutProps> = ({ children }) => (
  <div className="flex min-h-screen flex-col bg-background text-ink">
    <Navbar />
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="mx-auto w-full max-w-7xl flex-1 px-4 pt-24 sm:px-6 lg:px-8"
    >
      {children || <React.Suspense fallback={null}><Outlet /></React.Suspense>}
    </motion.main>
    <SiteFooter />
    <div className="pointer-events-none fixed left-1/4 top-0 -z-10 h-[500px] w-[500px] rounded-full bg-primary/10 blur-[120px]" aria-hidden />
  </div>
);

export const MarketingLayoutWrapper = () => (
  <MarketingLayout>
    <Outlet />
  </MarketingLayout>
);
