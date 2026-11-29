import type { CSSProperties } from 'react';
import { ArrowRight, Menu, MessageCircle, Bot, ShieldCheck, Code2, Film, Link2 } from 'lucide-react';
import type { ThemeConfig } from './theme.types.js';
import { HEADING_SCALE, themeToVars } from './applyTheme.js';
import { cn } from '../../utils/cn.js';

const SAMPLE_SERVICES = [
  { icon: MessageCircle, name: 'Team chat', desc: 'Real-time messaging for your customers', price: '₹0.20 / msg' },
  { icon: Bot, name: 'Chatbots', desc: 'Automated answers on your website', price: '₹1.00 / reply' },
  { icon: ShieldCheck, name: 'Sign-in & captcha', desc: 'Secure login for your apps', price: '₹0.05 / check' },
  { icon: Code2, name: 'Code share', desc: 'Share snippets with a link', price: '₹0.10 / share' },
  { icon: Link2, name: 'Link share', desc: 'Short links with previews', price: '₹0.02 / link' },
  { icon: Film, name: 'Movie booking', desc: 'Tickets for local cinemas', price: 'Per booking' },
];

/**
 * A sample storefront rendered with a theme, used by the editor's live
 * preview. It applies the theme's CSS variables to its own root, so it shows
 * a draft without touching the rest of the page, and uses container queries
 * so desktop / tablet / mobile frames lay out like the real thing.
 */
export const ThemePreview = ({ theme, siteName }: { theme: ThemeConfig; siteName: string }) => {
  const { appearance: a, colors: c, hero } = theme;
  const { 'color-scheme': colorScheme, ...cssVars } = themeToVars(theme);
  const vars = { ...cssVars, colorScheme } as CSSProperties;
  const scale = HEADING_SCALE[theme.typography.headingScale];
  const name = theme.brand.siteName || siteName;

  const button = cn('inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-[var(--radius-button)] transition', {
    'bg-button text-button-fg': a.buttonStyle !== 'outline',
    'border-2 border-button text-button bg-transparent': a.buttonStyle === 'outline',
  });

  const card = cn('rounded-card p-4 bg-surface', {
    'shadow-[0_8px_24px_-12px_rgba(0,0,0,0.45)]': a.cardStyle === 'elevated',
    'border border-line': a.cardStyle === 'bordered',
  });

  const pageBg: CSSProperties =
    a.pageBackground === 'gradient' ? { backgroundImage: `linear-gradient(180deg, ${c.background}, color-mix(in oklab, ${c.primary} 14%, ${c.background}))` }
    : a.pageBackground === 'glow' ? { backgroundImage: `radial-gradient(60% 40% at 50% 0%, color-mix(in oklab, ${c.primary} 22%, transparent), transparent)` }
    : {};

  const navItem = (label: string, active = false) => (
    <span key={label} className={cn('px-3 py-1.5 text-sm', {
      'rounded-full bg-primary/15 text-ink': a.navStyle === 'pills' && active,
      'text-muted': !active,
      'border-b-2 border-primary text-ink rounded-none': a.navStyle === 'underline' && active,
      'text-ink font-medium': a.navStyle === 'minimal' && active,
    })}>{label}</span>
  );

  return (
    <div style={{ ...vars, ...pageBg, fontFamily: 'var(--font-body)', fontSize: `${theme.typography.baseSize}px` }} className="@container min-h-full bg-background text-ink">
      {/* Header */}
      <header className={cn('flex items-center gap-4 px-5 py-3', {
        'bg-header': a.headerStyle !== 'transparent',
        'border-b border-line': a.headerStyle === 'bordered',
      })}>
        <div className="flex min-w-0 items-center gap-2">
          {theme.brand.logo
            ? <img src={theme.brand.logo} alt="" className="h-7 max-w-24 object-contain" />
            : <span className="flex h-7 w-7 items-center justify-center rounded-ui bg-primary text-xs font-bold text-primary-fg">{name.charAt(0)}</span>}
          <span className="truncate font-semibold" style={{ fontFamily: 'var(--font-heading)' }}>{name}</span>
        </div>
        <nav className="ml-4 hidden items-center gap-1 @2xl:flex">
          {navItem('Home', true)}{navItem('Services')}{navItem('Pricing')}{navItem('Support')}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-sm text-muted @md:inline">Sign in</span>
          <span className={cn(button, 'hidden px-3 py-1.5 @md:inline-flex')}>Create account</span>
          <Menu className="h-5 w-5 text-muted @2xl:hidden" aria-hidden />
        </div>
      </header>

      {/* Hero */}
      {hero.enabled && (
        <section className="relative overflow-hidden px-5 py-12 @2xl:px-10 @2xl:py-16">
          {hero.image && <img src={hero.image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" />}
          <div className="relative max-w-2xl">
            {theme.brand.tagline && <p className="mb-3 text-sm font-medium text-primary">{theme.brand.tagline}</p>}
            <h1 style={{ fontSize: `clamp(${1.75 * scale}em, ${6 * scale}cqi, ${2.9 * scale}em)`, lineHeight: 1.15 }}>
              {hero.title || 'Your headline'}
            </h1>
            {hero.subtitle && <p className="mt-3 max-w-xl text-muted">{hero.subtitle}</p>}
            <div className="mt-6 flex flex-wrap gap-3">
              <span className={button}>{hero.ctaLabel || 'Get started'} <ArrowRight className="h-4 w-4" aria-hidden /></span>
              <span className="inline-flex items-center rounded-[var(--radius-button)] border border-line px-4 py-2.5 text-sm">View pricing</span>
            </div>
          </div>
        </section>
      )}

      {/* Categories / services */}
      <section className="px-5 pb-12 @2xl:px-10">
        <div className="mb-4 flex items-end justify-between gap-3">
          <h2 style={{ fontSize: `${1.35 * scale}em` }}>Our services</h2>
          <span className="text-sm text-primary">See all</span>
        </div>
        <div className={cn({
          'grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3': a.categoryLayout === 'grid',
          'flex flex-col gap-2': a.categoryLayout === 'list',
          'no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 @2xl:-mx-10 @2xl:px-10': a.categoryLayout === 'carousel',
        })}>
          {SAMPLE_SERVICES.map(({ icon: Icon, name: n, desc, price }) => (
            <article key={n} className={cn(card, a.categoryLayout === 'list' && 'flex items-center gap-4', a.categoryLayout === 'carousel' && 'w-60 shrink-0')}>
              <span className="mb-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-ui bg-primary/12 text-primary" style={a.categoryLayout === 'list' ? { marginBottom: 0 } : undefined}>
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-[1em] font-semibold">{n}</h3>
                <p className="mt-0.5 text-[0.85em] text-muted">{desc}</p>
              </div>
              <p className={cn('text-[0.85em] font-medium text-secondary', a.categoryLayout !== 'list' && 'mt-3')}>{price}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className={cn('bg-footer px-5 py-8 text-sm text-muted @2xl:px-10', a.footerStyle !== 'minimal' && 'border-t border-line')}>
        {a.footerStyle === 'columns' ? (
          <div className="grid grid-cols-2 gap-6 @2xl:grid-cols-4">
            <div className="col-span-2 @2xl:col-span-1"><p className="font-semibold text-ink">{name}</p><p className="mt-1">{theme.brand.tagline}</p></div>
            <div><p className="mb-2 font-medium text-ink">Product</p><p>Services</p><p>Pricing</p></div>
            <div><p className="mb-2 font-medium text-ink">Help</p><p>Support</p><p>Contact</p></div>
            <div><p className="mb-2 font-medium text-ink">Legal</p><p>Privacy</p><p>Terms</p></div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>© {new Date().getFullYear()} {name}</span>
            {a.footerStyle === 'simple' && <span className="flex gap-4"><span>Privacy</span><span>Terms</span><span>Support</span></span>}
          </div>
        )}
      </footer>
    </div>
  );
};
