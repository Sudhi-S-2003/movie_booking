import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import { Movie } from './models/movie.model.js';
import { enrichMovie, enrichMovies } from './movie.utils.js';
import type { AuthRequest } from '../../interfaces/auth.interface.js';
import { parsePage, buildPageEnvelope } from '../../utils/pagination.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';
import mongoose from 'mongoose';
import { MovieInterest } from './models/movieInterest.model.js';
import { MovieStatus, Language } from '../../constants/enums.js';

export const createMovie = async (req: Request, res: Response) => {
  try {
    const movie = await Movie.create(req.body);
    facetCache = null;
    res.status(201).json({ success: true, movie });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

/** A single query-string value (repeated keys and objects are ignored), trimmed and capped. */
const one = (v: unknown, max = 80): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** Comma-separated values limited to an allowed set (exact match). */
const allowedList = (v: unknown, allowed: readonly string[]): string[] =>
  one(v, 400).split(',').map((s) => s.trim()).filter((s) => allowed.includes(s));

/**
 * GET /api/movies
 *   q / search   text: title, cast, crew, tags or genre contains it (case-insensitive, taken literally)
 *   status       now-showing | upcoming | archived | all (default: all)
 *   genre        one or more, comma-separated (movie has ANY of them)
 *   language     one or more, comma-separated
 *   minimal      1 → only id, title, poster (pickers)
 */
export const getMovies = async (req: AuthRequest, res: Response) => {
  try {
    const pageParams = parsePage(req);
    const { skip, limit } = pageParams;

    const text = one(req.query.q) || one(req.query.search);
    const statuses = allowedList(req.query.status, Object.values(MovieStatus));
    const genres = allowedList(req.query.genre, await movieFacetValues('genres'));
    const languages = allowedList(req.query.language, Object.values(Language));

    const filter: Record<string, unknown> = {};
    if (statuses.length) filter.showStatus = { $in: statuses };
    if (genres.length) filter.genres = { $in: genres };
    if (languages.length) filter.language = { $in: languages };
    if (text) {
      // Escaped: "c++" or "Kantara (" are searched as typed, never as a pattern.
      const rx = new RegExp(escapeRegex(text), 'i');
      filter.$or = [{ title: rx }, { 'cast.name': rx }, { 'crew.name': rx }, { tags: rx }, { genres: rx }];
    }

    let queryBuilder = Movie.find(filter);
    if (req.query.minimal) queryBuilder = queryBuilder.select('title _id posterUrl');

    const [movies, total] = await Promise.all([
      queryBuilder
        // Searching: alphabetical is easiest to scan; browsing: newest first. _id breaks ties so pages never overlap.
        .sort(text ? { title: 1, _id: 1 } : { releaseDate: -1, _id: -1 })
        .skip(skip)
        .limit(limit),
      Movie.countDocuments(filter)
    ]);

    const enrichedMovies = await enrichMovies(movies, req.user?.id);

    res.status(200).json({
      success: true,
      movies: enrichedMovies,
      pagination: buildPageEnvelope(total, pageParams),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

// Genres / languages actually present in the catalog (cached briefly; the catalog changes rarely).
let facetCache: { at: number; genres: string[]; languages: string[] } | null = null;
const FACET_TTL_MS = 60_000;
const movieFacetValues = async (field: 'genres' | 'languages'): Promise<string[]> => {
  if (!facetCache || Date.now() - facetCache.at > FACET_TTL_MS) {
    const [genres, languages] = await Promise.all([Movie.distinct('genres'), Movie.distinct('language')]);
    facetCache = {
      at: Date.now(),
      genres: (genres as string[]).filter(Boolean).sort(),
      languages: (languages as string[]).filter(Boolean).sort(),
    };
  }
  return facetCache[field];
};

/** GET /api/movies/facets → the genres and languages the filters can offer. */
export const getMovieFacets = async (req: Request, res: Response) => {
  try {
    const [genres, languages] = await Promise.all([movieFacetValues('genres'), movieFacetValues('languages')]);
    res.set('Cache-Control', 'public, max-age=60').status(200).json({ success: true, genres, languages });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const getMovieById = async (req: AuthRequest, res: Response) => {
  try {
    const movie = await Movie.findById(req.params.id);
    if (!movie) {
      return res.status(404).json({ success: false, message: 'Movie not found' });
    }

    const enrichedMovie = await enrichMovie(movie, req.user?.id);

    res.status(200).json({ success: true, movie: enrichedMovie });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const updateMovie = async (req: Request, res: Response) => {
  try {
    const movie = await Movie.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
    facetCache = null;
    if (!movie) {
      return res.status(404).json({ success: false, message: 'Movie not found' });
    }
    res.status(200).json({ success: true, movie });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const deleteMovie = async (req: Request, res: Response) => {
  try {
    const movie = await Movie.findByIdAndDelete(req.params.id);
    if (movie) await MovieInterest.deleteMany({ movieId: movie._id });
    facetCache = null;
    if (!movie) {
      return res.status(404).json({ success: false, message: 'Movie not found' });
    }
    res.status(200).json({ success: true, message: 'Movie deleted successfully' });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const toggleInterest = async (req: AuthRequest, res: Response) => {
  try {
    const rawId = req.params.id;
    const userId = req.user!.id;

    if (typeof rawId !== 'string' || !mongoose.isValidObjectId(rawId)) return res.status(404).json({ success: false, message: 'Movie not found' });
    const id = new mongoose.Types.ObjectId(rawId);
    if (!(await Movie.exists({ _id: id }))) {
      return res.status(404).json({ success: false, message: 'Movie not found' });
    }

    // Atomic toggle: the unique (userId, movieId) index decides; the count moves
    // only when a row was really added or removed, so double clicks can't skew it.
    let isInterested: boolean;
    const removed = await MovieInterest.findOneAndDelete({ userId, movieId: id });
    if (removed) {
      isInterested = false;
      await Movie.updateOne({ _id: id, interestedCount: { $gt: 0 } }, { $inc: { interestedCount: -1 } });
    } else {
      try {
        await MovieInterest.create({ userId, movieId: id });
        await Movie.updateOne({ _id: id }, { $inc: { interestedCount: 1 } });
      } catch (err) {
        if ((err as { code?: number }).code !== 11000) throw err; // a parallel click already added it
      }
      isInterested = true;
    }

    const fresh = await Movie.findById(id).select('interestedCount').lean();
    res.status(200).json({ success: true, isInterested, interestedCount: fresh?.interestedCount ?? 0 });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
