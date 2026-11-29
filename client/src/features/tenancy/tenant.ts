/**
 * Reseller portals: the app is served under `/<resellerCode>/...`
 * (e.g. /demo/login, /demo/user/billing). Bare paths (/login) are the
 * default reseller's portal. The portal is detected once at startup and
 * becomes the router `basename`, so every in-app link keeps the prefix.
 *
 * Keep RESERVED in sync with server/src/modules/tenancy/tenancy.constants.ts.
 */
export const DEFAULT_PORTAL = 'platform';

const RESERVED = new Set([
  'admin', 'user', 'owner', 'api', 'login', 'logout', 'register', 'signup', 'dashboard', 'developers',
  'pricing', 'subscription', 'movies', 'movie', 'cinemas', 'theatre', 'theatres', 'booking', 'checkout',
  'success', 'ticket', 'search', 'hashtag', 'post', 'chat', 'code-share', 'code-share-v2', 'docs',
  'docs-test', 'oauth', 'settings', 'billing', 'services', 'account', 'customers', 'support', 'help', 'assets',
  'static', 'public', 'health', 'www', 'app', 'mail', 'platform-admin', 'my-bookings', 'forgot-password',
]);

const CODE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;

export interface Portal {
  /** Reseller code from the URL, or null for the default portal. */
  code: string | null;
  /** Router basename: "/<code>" or "" for the default portal. */
  basename: string;
}

/** Read the portal from the current URL (call once at startup). */
export const detectPortal = (pathname = window.location.pathname): Portal => {
  const first = pathname.split('/')[1]?.toLowerCase() ?? '';
  if (!first || RESERVED.has(first) || !CODE_PATTERN.test(first) || first === DEFAULT_PORTAL) {
    return { code: null, basename: '' };
  }
  return { code: first, basename: `/${first}` };
};

export const currentPortal: Portal = typeof window === 'undefined' ? { code: null, basename: '' } : detectPortal();

/** Value for the X-Reseller header on every API request. */
export const portalHeaderValue = (): string => currentPortal.code ?? DEFAULT_PORTAL;

/** Absolute browser path inside a portal: portalPath('demo', '/login') → '/demo/login'. */
export const portalPath = (code: string | null | undefined, path: string): string => {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return !code || code === DEFAULT_PORTAL ? clean : `/${code}${clean}`;
};

/** Full URL inside a portal, e.g. for invite links customers can open. */
export const portalUrl = (code: string | null | undefined, path: string): string =>
  `${window.location.origin}${portalPath(code, path)}`;

let redirecting = false;

/** Leave the current portal for another one (full reload so the basename changes). */
export const goToPortal = (code: string | null | undefined, path = '/login') => {
  if (redirecting) return;
  redirecting = true;
  window.location.replace(portalPath(code, path));
};

/**
 * The API resolved a different portal than the URL asked for (unknown or
 * inactive reseller): continue on the default portal at the same page.
 */
export const handleResolvedPortal = (resolved: string | null | undefined) => {
  if (!resolved || !currentPortal.code || resolved === currentPortal.code) return;
  const rest = window.location.pathname.slice(currentPortal.basename.length) || '/';
  goToPortal(resolved === DEFAULT_PORTAL ? null : resolved, `${rest}${window.location.search}`);
};
