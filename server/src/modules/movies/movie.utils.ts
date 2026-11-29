import { Watchlist } from './models/watchlist.model.js';
import { MovieInterest } from './models/movieInterest.model.js';

/**
 * Add the viewer's personal flags (isWatchlisted, isInterested) to a page of movies.
 * Looks up only the movies on this page (indexed { userId, movieId }), never the
 * viewer's whole watchlist or interest history.
 */
export const enrichMovies = async (movies: any[], userId?: string) => {
  const objs = movies.map((m) => (typeof m.toObject === 'function' ? m.toObject() : m));
  let watched = new Set<string>();
  let interested = new Set<string>();

  if (userId && objs.length) {
    const ids = objs.map((m) => m._id);
    const [w, i] = await Promise.all([
      Watchlist.find({ userId, movieId: { $in: ids } }).select('movieId').lean(),
      MovieInterest.find({ userId, movieId: { $in: ids } }).select('movieId').lean(),
    ]);
    watched = new Set(w.map((x) => String(x.movieId)));
    interested = new Set(i.map((x) => String(x.movieId)));
  }

  return objs.map((m) => ({
    ...m,
    isWatchlisted: watched.has(String(m._id)),
    isInterested: interested.has(String(m._id)),
  }));
};

/** Same flags for one movie. */
export const enrichMovie = async (movie: any, userId?: string) => {
  if (!movie) return movie;
  const [enriched] = await enrichMovies([movie], userId);
  return enriched;
};
