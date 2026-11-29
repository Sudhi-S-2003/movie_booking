import React, { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';

/**
 * Pages that manage their own internal scrolling (chat threads, support
 * tickets). They get a viewport-bounded content area so their message list
 * scrolls inside the page instead of the whole page growing.
 */
// Only the messenger and help-desk screens themselves (list + thread), not
// their sub-pages like /chat/:id/members, which scroll normally.
const FILL_VIEWPORT = /\/(chat|issues|support)(\/[^/]+)?\/?$/;

interface DashboardLayoutProps {
  sidebar: React.ReactNode;
  /** Right-aligned header content (balance, notifications, help…). */
  headerActions?: React.ReactNode;
  /** Shown in the header below LG, where the sidebar is hidden. */
  mobileBrand?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Responsive application shell.
 *   • LG+ (≥ 1024px): fixed sidebar beside a sticky header and the page.
 *   • Below LG: the sidebar becomes a drawer opened from the header's menu
 *     button; Escape, the backdrop, navigation or resizing up close it.
 */
export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ sidebar, headerActions, mobileBrand, children }) => {
  const { pathname } = useLocation();
  const fillViewport = FILL_VIEWPORT.test(pathname);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => { setDrawerOpen(false); }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawerOpen(false); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [drawerOpen]);

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => { if (e.matches) setDrawerOpen(false); };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background text-ink">
      {/* Desktop sidebar */}
      <aside className="custom-scrollbar hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-line bg-header px-3 py-5 lg:flex">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setDrawerOpen(false)} aria-hidden />
          <aside
            className="custom-scrollbar fixed inset-y-0 left-0 z-50 flex w-[min(84vw,300px)] flex-col overflow-y-auto border-r border-line bg-header px-3 py-5 shadow-2xl lg:hidden"
            style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1.25rem)' }}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-ui text-muted hover:bg-ink/10 hover:text-ink"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
            {sidebar}
          </aside>
        </>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header
          className="z-30 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-header/85 px-4 backdrop-blur-md sm:px-6"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="-ml-1 flex h-10 w-10 items-center justify-center rounded-ui text-muted hover:bg-ink/10 hover:text-ink lg:hidden"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <div className="min-w-0 flex-1 lg:hidden">{mobileBrand}</div>
          <div className="ml-auto flex items-center gap-2">{headerActions}</div>
        </header>

        {/* Page */}
        <main className="custom-scrollbar relative min-h-0 flex-1 overflow-y-auto">
          <div className={fillViewport
            ? 'flex h-full min-h-0 w-full flex-col overflow-hidden'
            : 'mx-auto flex min-h-full w-full max-w-[1400px] flex-col px-4 pb-16 pt-6 sm:px-6 sm:pt-8 lg:px-10'}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
