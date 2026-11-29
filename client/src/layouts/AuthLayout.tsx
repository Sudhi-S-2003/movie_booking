import { motion, AnimatePresence } from 'framer-motion';
import { Outlet, useLocation } from 'react-router-dom';
import { Check } from 'lucide-react';
import { SITE_CONFIG } from '../config/site.config.js';
import { useBrandName } from '../features/tenancy/useTenant.js';
import { usePublishedTheme } from '../features/theme/useTheme.js';
import { BrandMark } from '../components/sidebar/BrandMark.js';

const COPY: Record<string, { title: string; subtitle: string }> = {
  '/login': { title: 'Welcome back', subtitle: 'Sign in to your account to continue.' },
  '/register': { title: 'Create your account', subtitle: 'It only takes a minute to get started.' },
};

/**
 * Sign-in / sign-up shell. Branding (logo, name, tagline, banner image and
 * colours) comes from the portal's published theme.
 */
export const AuthLayout = () => {
  const { pathname } = useLocation();
  const brand = useBrandName();
  const { data: theme } = usePublishedTheme();
  const copy = COPY[pathname] ?? { title: 'Account access', subtitle: 'Follow the steps below to continue.' };
  const heroImage = theme?.hero.image || SITE_CONFIG.assets.authBackground;

  return (
    <div className="flex min-h-[100dvh] bg-background text-ink">
      {/* Brand panel (desktop) */}
      <aside className="relative hidden overflow-hidden bg-header lg:flex lg:w-[46%] xl:w-1/2">
        <div className="absolute inset-0 bg-cover bg-center opacity-35" style={{ backgroundImage: `url("${heroImage}")` }} aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-t from-header via-header/70 to-header/30" aria-hidden />
        <div className="relative z-10 flex w-full flex-col justify-between p-12 xl:p-16">
          <BrandMark />
          <div className="max-w-md space-y-6">
            <h2 className="text-4xl leading-tight text-ink xl:text-[2.75rem]">
              {theme?.brand.tagline || 'One account for every service'}
            </h2>
            <p className="text-base leading-relaxed text-muted">
              Messaging, chatbots, secure sign-in, developer tools and more. Turn on what you need and pay only for what you use.
            </p>
            <ul className="space-y-3 text-sm text-ink/85">
              {['Prepaid wallet or monthly invoice', 'Turn services on and off at any time', 'Two-step verification and passkeys'].map((t) => (
                <li key={t} className="flex items-center gap-3">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/20 text-primary"><Check className="h-3 w-3" aria-hidden /></span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-muted">© {SITE_CONFIG.year} {brand}</p>
        </div>
      </aside>

      {/* Form */}
      <main className="custom-scrollbar relative flex flex-1 items-start justify-center overflow-y-auto px-5 py-10 sm:items-center sm:px-10">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklab,var(--color-primary)_14%,transparent),transparent)]" aria-hidden />
        <div className="relative w-full max-w-[420px]">
          <div className="mb-10 lg:hidden"><BrandMark /></div>
          <motion.div key={pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-8 space-y-1.5">
            <h1 className="text-[1.75rem] text-ink">{copy.title}</h1>
            <p className="text-[0.9375rem] text-muted">{copy.subtitle}</p>
          </motion.div>
          <AnimatePresence mode="wait">
            <motion.div key={pathname} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.2 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
};
