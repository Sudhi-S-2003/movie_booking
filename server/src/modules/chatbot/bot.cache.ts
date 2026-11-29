/** Small TTL+LRU cache and the runtime's live-bot cache (shared by service + runtime). */
import type mongoose from 'mongoose';

export class Lru<V> {
  private m = new Map<string, { v: V; exp: number }>();
  constructor(private max: number, private ttlMs: number) {}
  get(k: string): V | undefined {
    const e = this.m.get(k);
    if (!e) return undefined;
    if (e.exp < Date.now()) { this.m.delete(k); return undefined; }
    this.m.delete(k); this.m.set(k, e);
    return e.v;
  }
  set(k: string, v: V) {
    this.m.delete(k);
    if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value as string);
    this.m.set(k, { v, exp: Date.now() + this.ttlMs });
  }
  deletePrefix(p: string) { for (const k of this.m.keys()) if (k.startsWith(p)) this.m.delete(k); }
  clear() { this.m.clear(); }
}

export interface LiveBot { id: mongoose.Types.ObjectId; name: string; avatarUrl: string; liveVersion: number; secrets: Record<string, string> }

/**
 * owner:channel → live bot (or null). Invalidated on every bot write on this
 * node; the 10 s TTL bounds staleness on other nodes.
 */
export const liveBotCache = new Lru<LiveBot | null>(5000, 10_000);
export const invalidateBotCache = (ownerId: unknown) => { liveBotCache.deletePrefix(`${String(ownerId)}:`); botByIdCache.clear(); };

/** conversationId → binding (or null = not bound). Invalidated on every binding write on this node. */
export const bindingCache = new Lru<import('./models/bot.model.js').IBotBinding | null>(20_000, 15_000);
export const invalidateBinding = (conversationId: string) => bindingCache.deletePrefix(conversationId);
/** botId → live bot snapshot for the runtime. */
export const botByIdCache = new Lru<LiveBot | null>(5000, 10_000);
