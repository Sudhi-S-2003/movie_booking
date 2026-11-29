import type { Socket } from 'socket.io-client';
import { canConnect, createSocket } from './connection.js';
import type { AckResult, NamespaceAccess, ServerEvent, ServerToClientEvents } from './events.js';

export type SocketEventHandler<T = any> = (payload: T) => void;

/**
 * How long to hold the socket open after the last consumer releases it.
 * Covers React StrictMode double-mount and quick route toggles.
 */
const DISCONNECT_GRACE_MS = 2_000;

interface RoomEntry { refs: number; join: () => void; leave: () => void }

/**
 * Base class for per-namespace services, all sharing one Manager connection.
 *
 *  - Ref-counted `connect()` / `disconnect()` with a grace period.
 *  - Room registry with ref counts: `acquireRoom(key, join, leave)` returns a
 *    release function; the room is joined once while any holder exists and is
 *    re-joined automatically after every reconnect.
 *  - `on()` returns an unsubscribe function; one underlying socket listener per
 *    event, fanned out to subscribers, so hooks can't leak socket listeners.
 *  - `onReconnect()` callbacks fire on every post-initial connect (resync).
 *  - Window `online` / `focus` / `visibilitychange` poke an immediate reconnect.
 */
export abstract class EmitterSocket {
  protected readonly socket: Socket;
  private readonly access: NamespaceAccess;

  private readonly listeners = new Map<string, Set<SocketEventHandler>>();
  private readonly forwarded = new Set<string>();
  private onReconnectCallbacks = new Set<() => void>();
  private readonly rooms = new Map<string, RoomEntry>();

  private connectCount = 0;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private everConnected = false;

  protected constructor(namespace: string, access: NamespaceAccess) {
    this.access = access;
    this.socket = createSocket(namespace, access, () => this.connectCount > 0);

    this.socket.on('connect', () => {
      // Rejoin every held room (server state was lost with the old socket).
      this.rooms.forEach((r) => r.join());
      const wasReconnect = this.everConnected;
      this.everConnected = true;
      if (wasReconnect) {
        this.onReconnectCallbacks.forEach((cb) => {
          try { cb(); } catch (err) { console.error(`[Socket ${namespace}] reconnect cb:`, err); }
        });
      }
    });

    this.socket.on('disconnect', (reason: Socket.DisconnectReason) => {
      // Server kick (deploy, or session revoked): socket.io won't retry on its
      // own. Try once; a revoked session fails the handshake and stops there.
      if (reason === 'io server disconnect' && this.connectCount > 0) {
        setTimeout(() => this.pokeReconnect(), 1_000);
      }
    });

    if (typeof window !== 'undefined') {
      const poke = () => this.pokeReconnect();
      window.addEventListener('online', poke);
      window.addEventListener('focus', poke);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') poke();
      });
    }
  }

  // ── Connection lifecycle ─────────────────────────────────────────────────

  connect() {
    this.connectCount++;
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    this.pokeReconnect();
  }

  disconnect() {
    this.connectCount = Math.max(0, this.connectCount - 1);
    if (this.connectCount > 0) return;
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.disconnectTimer = setTimeout(() => {
      this.disconnectTimer = null;
      if (this.connectCount === 0) this.socket.disconnect();
    }, DISCONNECT_GRACE_MS);
  }

  /** Reconnect now if wanted, allowed and not already connected/connecting. */
  private pokeReconnect() {
    if (this.connectCount === 0 || this.socket.connected || this.socket.active) return;
    if (!canConnect(this.access)) return;
    this.socket.connect();
  }

  // ── Rooms ────────────────────────────────────────────────────────────────

  /**
   * Hold a room. `join` runs now (if connected) and after every reconnect;
   * `leave` runs when the last holder releases. Returns the release function.
   */
  protected acquireRoom(key: string, join: () => void, leave: () => void): () => void {
    let entry = this.rooms.get(key);
    if (entry) {
      entry.refs++;
    } else {
      entry = { refs: 1, join, leave };
      this.rooms.set(key, entry);
      if (this.socket.connected) join();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const e = this.rooms.get(key);
      if (!e) return;
      e.refs--;
      if (e.refs <= 0) {
        this.rooms.delete(key);
        if (this.socket.connected) e.leave();
      }
    };
  }

  /** Emit with an ack; resolves `{ ok:false, code:'INVALID' }` on timeout. */
  protected emitWithAck(event: string, ...args: unknown[]): Promise<AckResult> {
    return new Promise((resolve) => {
      this.socket.timeout(10_000).emit(event, ...args, (err: Error | null, res: AckResult) => {
        resolve(err ? { ok: false, code: 'INVALID' } : res);
      });
    });
  }

  // ── Event pub/sub ────────────────────────────────────────────────────────

  on<E extends ServerEvent>(event: E, callback: SocketEventHandler<ServerToClientEvents[E]>): () => void;
  on<T = any>(event: string, callback: SocketEventHandler<T>): () => void;
  on(event: string, callback: SocketEventHandler): () => void {
    this.forward(event);
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(callback);
    return () => { bucket!.delete(callback); };
  }

  /** Register a callback invoked on every post-initial reconnect. */
  onReconnect(callback: () => void): () => void {
    this.onReconnectCallbacks.add(callback);
    return () => { this.onReconnectCallbacks.delete(callback); };
  }

  get connected(): boolean {
    return this.socket.connected;
  }

  /** Attach the single underlying listener for an event (idempotent). */
  protected forward(event: string) {
    if (this.forwarded.has(event)) return;
    this.forwarded.add(event);
    this.socket.on(event, (payload: unknown) => {
      this.listeners.get(event)?.forEach((cb) => {
        try { cb(payload); } catch (err) { console.error(`[Socket] ${event} handler:`, err); }
      });
    });
  }
}
