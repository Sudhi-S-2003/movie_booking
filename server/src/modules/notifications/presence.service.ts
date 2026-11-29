import { User } from '../../models/user.model.js';
import { Session } from '../auth/models/session.model.js';
import { getPresenceNamespace } from '../../socket/index.js';

/** Presence broadcasts are coalesced over this window. */
const BROADCAST_MS = 1500;

class PresenceService {
  /**
   * In-memory tracking for single-server scale.
   * Efficiently tracks active tabs without external dependencies.
   */
  private userConnections = new Map<string, number>();
  private sessionConnections = new Map<string, number>();
  private lastSyncTimes = new Map<string, number>();

  /**
   * Track a new connection for a user and session.
   * Updates DB if this is the first connection.
   */
  async handleConnection(userId: string | null, sessionId: string | null) {
    if (sessionId) {
      const current = this.sessionConnections.get(sessionId) || 0;
      const next = current + 1;
      this.sessionConnections.set(sessionId, next);

      if (next === 1) {
        await Session.findByIdAndUpdate(sessionId, { isOnline: true, lastActive: new Date() });
      }
    }

    if (userId) {
      const current = this.userConnections.get(userId) || 0;
      const next = current + 1;
      this.userConnections.set(userId, next);

      if (next === 1) {
        await User.findByIdAndUpdate(userId, { isOnline: true });
        this.broadcastStatus(userId, true);
      }
    }
  }

  /**
   * Track a disconnection.
   * Updates DB if this was the last active connection.
   */
  async handleDisconnect(userId: string | null, sessionId: string | null) {
    if (sessionId) {
      const current = this.sessionConnections.get(sessionId) || 1;
      const next = current - 1;

      if (next <= 0) {
        this.sessionConnections.delete(sessionId);
        this.lastSyncTimes.delete(sessionId);
        await Session.findByIdAndUpdate(sessionId, { isOnline: false, lastActive: new Date() });
      } else {
        this.sessionConnections.set(sessionId, next);
      }
    }

    if (userId) {
      const current = this.userConnections.get(userId) || 1;
      const next = current - 1;

      if (next <= 0) {
        this.userConnections.delete(userId);
        const lastSeen = new Date();
        await User.findByIdAndUpdate(userId, { isOnline: false, lastSeen });
        this.broadcastStatus(userId, false, lastSeen);
      } else {
        this.userConnections.set(userId, next);
      }
    }
  }

  /**
   * Throttled heartbeat to keep lastActive fresh in DB without overloading it.
   * Only writes to MongoDB if the last update was more than 15 minutes ago.
   */
  async updateHeartbeat(sessionId: string | null) {
    if (!sessionId) return;

    const now = Date.now();
    const lastSync = this.lastSyncTimes.get(sessionId) || 0;
    
    // Only hit DB if last sync was more than 15 minutes ago
    if (now - lastSync > 15 * 60 * 1000) {
      await Session.findByIdAndUpdate(sessionId, { lastActive: new Date() });
      this.lastSyncTimes.set(sessionId, now);
    }
  }

  /**
   * Coalesced presence broadcast: changes are buffered for BROADCAST_MS and
   * only the final state per user is emitted, and only if it differs from
   * what was last announced. A tab reload (offline → online inside the
   * window) therefore emits nothing.
   */
  private pending = new Map<string, { isOnline: boolean; lastSeen?: Date | undefined }>();
  private announced = new Map<string, boolean>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  private broadcastStatus(userId: string, isOnline: boolean, lastSeen?: Date) {
    this.pending.set(userId, { isOnline, lastSeen });
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), BROADCAST_MS);
    this.flushTimer.unref?.();
  }

  private flush() {
    this.flushTimer = null;
    const ns = getPresenceNamespace();
    for (const [userId, s] of this.pending) {
      const was = this.announced.get(userId) ?? false;
      if (was === s.isOnline) continue;
      if (s.isOnline) this.announced.set(userId, true);
      else this.announced.delete(userId);
      ns.emit('status_change', { userId, isOnline: s.isOnline, lastSeen: s.lastSeen });
    }
    this.pending.clear();
  }
}

export const presenceService = new PresenceService();
