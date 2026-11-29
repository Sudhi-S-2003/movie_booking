import { Manager, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import { useAuthStore } from '../../store/authStore.js';
import { env } from '../../config/env.js';
import { portalHeaderValue } from '../../features/tenancy/tenant.js';
import { refreshAccessToken } from '../api/http.js';
import type { NamespaceAccess } from './events.js';

/**
 * SocketManager — ONE engine.io connection (socket.io Manager) multiplexing
 * every namespace.
 *
 *  - `auth` is a callback, so each (re)connect sends the CURRENT access token
 *    and portal code (never a stale token captured at construction).
 *  - connect_error `TOKEN_EXPIRED` / `UNAUTHORIZED` → shared single-flight
 *    refresh (same promise as http.ts), then reconnect. A failed refresh stops
 *    retrying (http.ts handles logout on its own 401s).
 *  - A token change in authStore (HTTP refresh, login) reconnects every
 *    authenticated namespace with the new token; logout disconnects them.
 *  - Backoff: exponential, 1 s → 30 s, 50 % jitter, forever.
 */

const SOCKET_URL = env.VITE_SOCKET_URL;

export const manager = new Manager(SOCKET_URL, {
  autoConnect:          false,
  withCredentials:      true,
  reconnection:         true,
  reconnectionAttempts: Infinity,
  reconnectionDelay:    1_000,
  reconnectionDelayMax: 30_000,
  randomizationFactor:  0.5,
  timeout:              20_000,
});

// ── Connection status (for the global banner) ──────────────────────────────
export type ConnectionStatus = 'idle' | 'connected' | 'reconnecting';
interface StatusState { status: ConnectionStatus; set: (s: ConnectionStatus) => void }
export const useSocketStatus = create<StatusState>((set) => ({ status: 'idle', set: (status) => set({ status }) }));

// ── Guest credentials (signed chat link) ───────────────────────────────────
type GuestAuth = { signature: string; expiresAt: string; conversationId: string };
let guestAuth: GuestAuth | null = null;

interface Registered { socket: Socket; access: NamespaceAccess; wanted: () => boolean }
const registry = new Set<Registered>();

/** May a socket of this access level connect right now? */
export const canConnect = (access: NamespaceAccess): boolean => {
  if (access === 'public') return true;
  if (useAuthStore.getState().token) return true;
  return access === 'guestable' && !!guestAuth;
};

/** Set / clear guest credentials (signed chat link) before connecting. */
export const setGuestSocketAuth = (auth: GuestAuth | null) => {
  const changed = JSON.stringify(auth) !== JSON.stringify(guestAuth);
  guestAuth = auth;
  if (changed) reconnectWhere((r) => r.access === 'guestable');
};

const reconnectWhere = (pred: (r: Registered) => boolean) => {
  for (const r of registry) {
    if (!pred(r)) continue;
    if (r.socket.connected || r.socket.active) r.socket.disconnect();
    if (r.wanted() && canConnect(r.access)) r.socket.connect();
  }
};

let refreshing = false;
const recoverAuth = async (failed: Socket) => {
  if (refreshing) return;
  if (!useAuthStore.getState().refreshToken) { failed.disconnect(); return; }
  refreshing = true;
  try {
    await refreshAccessToken(); // authStore subscription below reconnects everyone
  } catch {
    // Refresh refused: stop hammering; next login reconnects.
    for (const r of registry) if (r.access !== 'public') r.socket.disconnect();
  } finally {
    refreshing = false;
  }
};

const updateStatus = () => {
  const wanted = [...registry].filter((r) => r.wanted() && canConnect(r.access));
  if (wanted.length === 0) return useSocketStatus.getState().set('idle');
  const allUp = wanted.every((r) => r.socket.connected);
  useSocketStatus.getState().set(allUp ? 'connected' : 'reconnecting');
};

/**
 * Create a namespace socket on the shared manager. `wanted` tells the manager
 * whether a feature currently holds it open (ref count), so global token
 * changes only reconnect sockets something is actually using.
 */
export const createSocket = (namespace: string, access: NamespaceAccess, wanted: () => boolean): Socket => {
  const socket = manager.socket(namespace, {
    auth: (cb) => {
      const token = useAuthStore.getState().token;
      cb({
        ...(token ? { token } : {}),
        portal: portalHeaderValue(),
        ...(access === 'guestable' && guestAuth ? guestAuth : {}),
      });
    },
  });
  const entry: Registered = { socket, access, wanted };
  registry.add(entry);

  socket.on('connect', updateStatus);
  socket.on('disconnect', updateStatus);
  socket.on('connect_error', (err: Error & { data?: { code?: string } }) => {
    updateStatus();
    const code = err.data?.code;
    if (code === 'TOKEN_EXPIRED' || (code === 'UNAUTHORIZED' && useAuthStore.getState().token)) {
      void recoverAuth(socket);
    } else if (code === 'UNAUTHORIZED' || code === 'WRONG_PORTAL') {
      socket.disconnect(); // no credentials to fix it with — don't loop
    }
  });
  return socket;
};

// Token changed (login, HTTP refresh) → reconnect authenticated namespaces
// with the new token; logout → disconnect them.
let lastToken = useAuthStore.getState().token;
useAuthStore.subscribe((state) => {
  if (state.token === lastToken) return;
  const hadToken = !!lastToken;
  lastToken = state.token;
  if (!state.token) {
    for (const r of registry) if (r.access === 'user' || (r.access === 'guestable' && !guestAuth)) r.socket.disconnect();
    // Public sockets keep running but should drop the old identity.
    if (hadToken) reconnectWhere((r) => r.access === 'public' && r.socket.connected);
    updateStatus();
    return;
  }
  // A token refresh doesn't invalidate live sockets (the server checks at
  // handshake; revocation kicks them), so only revive the ones that are down.
  // On sign-in (no previous token) public sockets also reconnect to attach the user.
  reconnectWhere((r) => r.wanted() && (!r.socket.connected || (!hadToken && r.access === 'public')));
});

/** Disconnect everything (tests / HMR / hard logout). */
export const disconnectAll = () => {
  for (const r of registry) r.socket.disconnect();
  updateStatus();
};
