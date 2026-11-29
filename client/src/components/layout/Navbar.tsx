import { useState, memo } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ChevronDown, LayoutDashboard, LogOut, MapPin, Menu as MenuIcon } from 'lucide-react';
import { BrandMark } from '../sidebar/BrandMark.js';
import { dashboardPrefix, ROLE_LABELS } from '../../features/platform/useAccount.js';
import { useAuthStore } from '../../store/authStore.js';
import { useLogout } from '../../hooks/useLogout.js';
import { useBookingStore } from '../../store/bookingStore.js';
import { safeSession } from '../../utils/storage.js';
import { cn } from '../../utils/cn.js';
import { CitySelector } from './CitySelector.js';
import { Avatar, Button, buttonClass, Drawer, IconButton, Menu, SearchInput } from '../ui/index.js';

const NAV_LINKS = [
  { name: 'Movies', to: '/movies' },
  { name: 'Cinemas', to: '/cinemas' },
  { name: 'Pricing', to: '/pricing' },
];

export const Navbar = memo(() => {
  const { user, isAuthenticated } = useAuthStore();
  const { logout, isLoading } = useLogout();
  const { selectedCity, searchQuery, setSearchQuery } = useBookingStore();
  const [isCityModalOpen, setIsCityModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const navigate = useNavigate();

  const handleSearch = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery)}`);
      setIsMenuOpen(false);
    }
  };

  const handleAccessAccount = () => {
    // Store current path in sessionStorage for redirect after login
    const currentPath = window.location.pathname;
    // Don't store auth paths or root if not needed
    if (!['/login', '/register', '/logout'].includes(currentPath)) {
      safeSession.setItem('redirectPath', currentPath);
    }
  };

  const roleLabel = user?.role ? (ROLE_LABELS as Record<string, string>)[user.role] ?? user.role : '';
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn('rounded-ui px-3 py-2 text-sm font-medium transition-colors', isActive ? 'text-ink' : 'text-muted hover:text-ink');

  return (
    <>
      <nav className="fixed left-0 top-0 z-50 w-full border-b border-line bg-header/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4 lg:gap-6">
            <BrandMark />

            <button
              type="button"
              onClick={() => setIsCityModalOpen(true)}
              className="hidden items-center gap-2 rounded-ui border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink transition-colors hover:bg-ink/10 md:flex"
              aria-label={`Change city, currently ${selectedCity || 'all cities'}`}
            >
              <MapPin className="h-4 w-4 text-primary" aria-hidden />
              <span className="max-w-[10rem] truncate font-medium capitalize">{selectedCity || 'All cities'}</span>
              <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
            </button>

            <div className="hidden items-center gap-1 lg:flex">
              {NAV_LINKS.map((l) => <NavLink key={l.to} to={l.to} className={linkClass}>{l.name}</NavLink>)}
            </div>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              onKeyDown={handleSearch}
              placeholder="Search movies…"
              className="w-56 lg:w-64"
            />

            {isAuthenticated ? (
              <Menu
                label="Account menu"
                trigger={(props) => (
                  <button type="button" {...props} className="flex items-center gap-2 rounded-ui py-1 pl-1 pr-2 transition-colors hover:bg-ink/10">
                    <Avatar name={user?.name ?? '?'} size="sm" />
                    <span className="hidden text-left xl:block">
                      <span className="block text-sm font-medium leading-tight text-ink">{user?.name}</span>
                      <span className="block text-xs leading-tight text-muted">{roleLabel}</span>
                    </span>
                    <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
                  </button>
                )}
                items={[
                  { label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" aria-hidden />, onSelect: () => navigate(dashboardPrefix(user?.role)) },
                  { label: isLoading ? 'Signing out…' : 'Sign out', icon: <LogOut className="h-4 w-4" aria-hidden />, danger: true, disabled: isLoading, onSelect: () => void logout() },
                ]}
              />
            ) : (
              <Link to="/login" onClick={handleAccessAccount} className={buttonClass('primary')}>
                Sign in
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <IconButton variant="secondary" label="Choose city" onClick={() => setIsCityModalOpen(true)}>
              <MapPin className="h-5 w-5" aria-hidden />
            </IconButton>
            <IconButton variant="secondary" label="Open menu" aria-expanded={isMenuOpen} onClick={() => setIsMenuOpen(true)}>
              <MenuIcon className="h-5 w-5" aria-hidden />
            </IconButton>
          </div>
        </div>
      </nav>

      <Drawer
        open={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        title="Menu"
        width="sm"
        footer={
          isAuthenticated ? (
            <div className="grid w-full grid-cols-2 gap-2">
              <Link to={dashboardPrefix(user?.role)} onClick={() => setIsMenuOpen(false)} className={buttonClass('secondary')}>
                Dashboard
              </Link>
              <Button
                variant="danger"
                loading={isLoading}
                onClick={async () => {
                  await logout();
                  setIsMenuOpen(false);
                }}
              >
                Sign out
              </Button>
            </div>
          ) : (
            <Link
              to="/login"
              onClick={() => {
                handleAccessAccount();
                setIsMenuOpen(false);
              }}
              className={cn(buttonClass('primary'), 'w-full')}
            >
              Sign in
            </Link>
          )
        }
      >
        <div className="space-y-6">
          <SearchInput value={searchQuery} onChange={setSearchQuery} onKeyDown={handleSearch} placeholder="Search movies…" />

          <button
            type="button"
            onClick={() => { setIsMenuOpen(false); setIsCityModalOpen(true); }}
            className="flex w-full items-center gap-3 rounded-ui border border-line bg-surface-2/60 px-3 py-2.5 text-left text-sm transition-colors hover:bg-ink/10"
          >
            <MapPin className="h-4 w-4 text-primary" aria-hidden />
            <span className="flex-1">
              <span className="block text-xs text-muted">Your city</span>
              <span className="block font-medium text-ink">{selectedCity || 'All cities'}</span>
            </span>
            <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
          </button>

          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) => cn('rounded-ui px-3 py-2.5 text-base font-medium transition-colors hover:bg-ink/10', isActive ? 'bg-ink/5 text-ink' : 'text-muted hover:text-ink')}
              >
                {l.name}
              </NavLink>
            ))}
          </div>

          {isAuthenticated && (
            <div className="flex items-center gap-3 border-t border-line pt-4">
              <Avatar name={user?.name ?? '?'} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{user?.name}</p>
                <p className="text-xs text-muted">{roleLabel}</p>
              </div>
            </div>
          )}
        </div>
      </Drawer>

      <CitySelector isOpen={isCityModalOpen} onClose={() => setIsCityModalOpen(false)} />
    </>
  );
});

Navbar.displayName = 'Navbar';
