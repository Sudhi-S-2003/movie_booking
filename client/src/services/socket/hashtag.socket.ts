import { EmitterSocket } from './emitter-socket.js';
import { NS } from './events.js';
import type { Post } from '../api/posts.api.js';
import type { Hashtag } from '../api/hashtags.api.js';

type Listener = () => void;

interface State {
  viewers: number;
  newPosts: Post[];                 // posts that arrived after we loaded the page
  likes: Record<string, { likeCount: number; liked?: boolean }>;
  stats: Hashtag | null;
  typing: string | null;
}

const TYPING_THROTTLE_MS = 2_000;
const empty = (): State => ({ viewers: 0, newPosts: [], likes: {}, stats: null, typing: null });

/** Hashtag live feed (public namespace). Exposes a useSyncExternalStore snapshot. */
class HashtagSocketService extends EmitterSocket {
  private storeListeners = new Set<Listener>();
  private slug: string | null = null;
  private release: (() => void) | null = null;
  private state: State = empty();
  private typingTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTyping = 0;

  constructor() {
    super(NS.hashtag, 'public');
    this.on('hashtag:viewers', ({ slug, viewers }) => {
      if (slug === this.slug) this.patch({ viewers });
    });
    this.on('hashtag:stats', ({ slug, hashtag }) => {
      if (slug === this.slug) this.patch({ stats: hashtag as Hashtag });
    });
    this.on('post:new', ({ slug, post }) => {
      if (slug === this.slug) this.patch({ newPosts: [post as Post, ...this.state.newPosts] });
    });
    this.on('post:liked', ({ slug, postId, likeCount, liked }) => {
      if (slug === this.slug) this.patch({ likes: { ...this.state.likes, [postId]: { likeCount, liked } } });
    });
    this.on('hashtag:typing', ({ slug, userName }) => {
      if (slug !== this.slug) return;
      if (this.typingTimer) clearTimeout(this.typingTimer);
      this.typingTimer = setTimeout(() => this.patch({ typing: null }), 2500);
      this.patch({ typing: userName ?? 'Someone' });
    });
  }

  private patch(p: Partial<State>) {
    this.state = { ...this.state, ...p };
    this.storeListeners.forEach((l) => l());
  }

  join(slug: string) {
    if (this.slug === slug) return;
    this.leave();
    this.connect();
    this.slug = slug;
    this.state = empty();
    this.release = this.acquireRoom(
      `hashtag:${slug}`,
      () => { this.socket.emit('join', { slug }); },
      () => { this.socket.emit('leave', { slug }); },
    );
    this.patch({});
  }

  leave() {
    if (!this.release) return;
    this.release();
    this.release = null;
    this.slug = null;
    this.disconnect();
  }

  /** Throttled; the server only relays it for signed-in users. */
  sendTyping(_userName?: string) {
    if (!this.slug || Date.now() - this.lastTyping < TYPING_THROTTLE_MS) return;
    this.lastTyping = Date.now();
    this.socket.emit('typing', { slug: this.slug });
  }

  /** Caller can consume and clear the buffered "new posts since load" list. */
  drainNewPosts(): Post[] {
    const drained = this.state.newPosts;
    this.patch({ newPosts: [] });
    return drained;
  }

  getSnapshot = () => this.state;

  subscribe = (listener: Listener) => {
    this.storeListeners.add(listener);
    return () => { this.storeListeners.delete(listener); };
  };
}

export const hashtagSocket = new HashtagSocketService();
