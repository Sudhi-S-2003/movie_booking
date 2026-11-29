import type { Namespace } from 'socket.io';
import { z } from 'zod';
import { Hashtag } from '../models/hashtag.model.js';
import { onEvent, LIMITS } from '../../../socket/guards.js';
import { rooms, type SocketData } from '../../../socket/events.js';

/**
 * Hashtag channel — live blog feed (public; a token attaches the user).
 *
 * Rooms: hashtag:<slug>
 * Server → client: post:new, post:liked, hashtag:stats, hashtag:viewers, hashtag:typing
 * Client → server: join { slug }, leave { slug }, typing { slug }
 *
 * Typing is accepted from signed-in users only and carries the server-known
 * name (the client used to send its own `userName`, which anyone could spoof).
 * Viewer counts are per node (approximate under the Redis adapter).
 */
const slugPayload = z.object({ slug: z.string().min(1).max(100).regex(/^[\p{L}\p{N}_-]+$/u) });
const MAX_JOINED = 5;
const viewerCounts = new Map<string, number>();

const bumpViewers = (slug: string, delta: number) => {
  const next = Math.max(0, (viewerCounts.get(slug) ?? 0) + delta);
  if (next === 0) viewerCounts.delete(slug); else viewerCounts.set(slug, next);
  return next;
};

export const registerHashtagHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const data = socket.data as SocketData;
    const joined = new Set<string>();

    const leave = (slug: string) => {
      if (!joined.delete(slug)) return;
      socket.leave(rooms.hashtag(slug));
      namespace.to(rooms.hashtag(slug)).emit('hashtag:viewers', { slug, viewers: bumpViewers(slug, -1) });
    };

    onEvent(socket, 'join', slugPayload, async ({ slug }) => {
      if (joined.has(slug) || joined.size >= MAX_JOINED) return;
      joined.add(slug);
      await socket.join(rooms.hashtag(slug));
      namespace.to(rooms.hashtag(slug)).emit('hashtag:viewers', { slug, viewers: bumpViewers(slug, 1) });
      const hashtag = await Hashtag.findOne({ slug }).select('name slug postCount followerCount viewCount trendingScore').lean();
      if (hashtag && socket.connected) socket.emit('hashtag:stats', { slug, hashtag });
    }, LIMITS.join);

    onEvent(socket, 'leave', slugPayload, ({ slug }) => leave(slug), LIMITS.join);

    onEvent(socket, 'typing', slugPayload, ({ slug }) => {
      if (!data.userId || !joined.has(slug)) return;
      socket.to(rooms.hashtag(slug)).emit('hashtag:typing', { slug, userName: data.userName });
    }, LIMITS.typing);

    socket.on('disconnect', () => { for (const slug of [...joined]) leave(slug); });
  });
};
