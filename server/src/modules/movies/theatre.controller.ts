import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { Theatre } from './models/theatre.model.js';
import { Showtime } from './models/showtime.model.js';
import { Review } from '../social/models/review.model.js';
import { parsePage, buildPageEnvelope } from '../../utils/pagination.js';
import { getParam } from '../../utils/params.utils.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';

// GET /api/theatres?city=&q=&page=&limit=
export const getAllTheatres = async (req: Request, res: Response) => {
  try {
    const { city, q } = req.query as { city?: string; q?: string };
    const filter: Record<string, unknown> = {};

    // Search is taken literally (escaped), case-insensitive, on name, address or tags.
    if (typeof city === 'string' && city) filter.city = city;
    if (typeof q === 'string' && q.trim()) {
      const rx = new RegExp(escapeRegex(q.trim().slice(0, 80)), 'i');
      filter.$or = [{ name: rx }, { address: rx }, { tags: rx }];
    }

    const page = parsePage(req);
    const [theatres, total] = await Promise.all([
      Theatre.find(filter)
        .sort({ name: 1 })
        .skip(page.skip)
        .limit(page.limit)
        .lean(),
      Theatre.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      theatres,
      pagination: buildPageEnvelope(total, page),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

// GET /api/theatres/cities?q=&page=&limit=
export const getCities = async (req: Request, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const page = parsePage(req);

    // Filter, group, sort and page inside the database (served by the { city } index),
    // instead of loading every city and slicing it in memory.
    const [result] = await Theatre.aggregate<{ items: Array<{ _id: string }>; total: Array<{ n: number }> }>([
      ...(q ? [{ $match: { city: new RegExp(escapeRegex(q), 'i') } }] : []),
      { $group: { _id: '$city' } },
      { $sort: { _id: 1 } },
      { $facet: { items: [{ $skip: page.skip }, { $limit: page.limit }], total: [{ $count: 'n' }] } },
    ]);

    res.status(200).json({
      success: true,
      cities: (result?.items ?? []).map((c) => c._id).filter(Boolean),
      pagination: buildPageEnvelope(result?.total[0]?.n ?? 0, page),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

// GET /api/theatres/:id — detail only; reviews and showtimes are separate endpoints
export const getTheatreById = async (req: Request, res: Response) => {
  try {
    const id = req.params.id!;
    const theatre = await Theatre.findById(id).lean();

    if (!theatre) {
      return res.status(404).json({ success: false, message: 'Theatre not found' });
    }

    res.status(200).json({ success: true, theatre });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

// GET /api/theatres/:id/reviews?page=&limit=
export const getTheatreReviews = async (req: Request, res: Response) => {
  try {
    const id = req.params.id!;
    const page = parsePage(req);
    const filter = { targetId: id, targetType: 'Theatre' } as const;

    const [reviews, total] = await Promise.all([
      Review.find(filter)
        .populate('userId', 'name username avatar')
        .sort({ createdAt: -1 })
        .skip(page.skip)
        .limit(page.limit)
        .lean(),
      Review.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      reviews,
      pagination: buildPageEnvelope(total, page),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

// GET /api/theatres/:id/showtimes?from=&to=&page=&limit=
export const getShowtimesByTheatre = async (req: Request, res: Response) => {
  try {
    const id = getParam(req, 'id');
    const { date, isActive, q, movieId } = req.query as { date?: string; isActive?: string; q?: string; movieId?: string };
    const pageParams = parsePage(req, 20);

    const match: any = { theatreId: new Types.ObjectId(id) };

    if (movieId) {
      match.movieId = new Types.ObjectId(movieId);
    }

    if (date) {
      const startOfDay = new Date(date);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(date);
      endOfDay.setHours(23, 59, 59, 999);
      match.startTime = { $gte: startOfDay, $lte: endOfDay };
    }

    if (isActive !== undefined) {
      match.isActive = isActive === 'true';
    } else {
      match.isActive = true;
    }

    const pipeline: any[] = [
      { $match: match },
      {
        $lookup: {
          from: 'movies',
          localField: 'movieId',
          foreignField: '_id',
          as: 'movie'
        }
      },
      { $unwind: '$movie' },
      {
        $lookup: {
          from: 'screens',
          localField: 'screenId',
          foreignField: '_id',
          as: 'screen'
        }
      },
      { $unwind: '$screen' }
    ];

    // Filter by movie title
    if (q) {
      pipeline.push({
        $match: { 'movie.title': new RegExp(escapeRegex(String(q).trim().slice(0, 80)), 'i') }
      });
    }

    pipeline.push({ $sort: { startTime: 1 } });

    // Handle Pagination
    const countPipeline = [...pipeline, { $count: 'total' }];
    
    pipeline.push({ $skip: pageParams.skip });
    pipeline.push({ $limit: pageParams.limit });

    pipeline.push({
      $project: {
        _id: 1,
        movieId: '$movie',
        theatreId: 1,
        screenId: '$screen',
        startTime: 1,
        endTime: 1,
        format: 1,
        isActive: 1,
        pricingOverrides: 1
      }
    });

    const [showtimes, totalRes] = await Promise.all([
      Showtime.aggregate(pipeline),
      Showtime.aggregate(countPipeline)
    ]);

    const total = totalRes[0]?.total || 0;

    res.status(200).json({
      success: true,
      showtimes,
      pagination: buildPageEnvelope(total, pageParams)
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
