import { env } from '../env.js';

/**
 * Browser origins allowed to call the API and open sockets. Shared by the
 * Express CORS middleware and the Socket.io server so both stay in sync.
 */
export const allowedOrigins: string[] = (() => {
  const list = [
    env.FRONTEND_URL,
    ...env.CORS_EXTRA_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  ];
  // Local development: "localhost" and "127.0.0.1" are different origins to a
  // browser, so accept both spellings of the frontend URL.
  if (env.NODE_ENV !== 'production') {
    for (const o of [...list]) {
      if (o.includes('//localhost')) list.push(o.replace('//localhost', '//127.0.0.1'));
      else if (o.includes('//127.0.0.1')) list.push(o.replace('//127.0.0.1', '//localhost'));
    }
  }
  return list;
})();
