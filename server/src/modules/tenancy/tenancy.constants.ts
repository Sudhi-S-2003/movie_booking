/**
 * Reseller portals live at `/<resellerCode>/...` in the web app. A code may
 * never equal a top-level app route, or that route would be shadowed.
 * Keep in sync with client/src/features/tenancy/tenant.ts.
 */
export const RESERVED_CODES: ReadonlySet<string> = new Set([
  'admin', 'user', 'owner', 'api', 'login', 'logout', 'register', 'signup', 'dashboard', 'developers',
  'pricing', 'subscription', 'movies', 'movie', 'cinemas', 'theatre', 'theatres', 'booking', 'checkout',
  'success', 'ticket', 'search', 'hashtag', 'post', 'chat', 'code-share', 'code-share-v2', 'docs',
  'docs-test', 'oauth', 'settings', 'billing', 'services', 'account', 'customers', 'support', 'help', 'assets',
  'static', 'public', 'health', 'www', 'app', 'mail', 'platform-admin', 'my-bookings', 'forgot-password',
]);

/** Code of the default reseller (the protected super admin's own portal). */
export const DEFAULT_RESELLER_CODE = 'platform';

export const RESELLER_CODE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;

export const isValidResellerCode = (code: string): boolean =>
  RESELLER_CODE_PATTERN.test(code) && !RESERVED_CODES.has(code);
