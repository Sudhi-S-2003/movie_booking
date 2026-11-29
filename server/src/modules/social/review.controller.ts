import { sendError } from '../../core/http/error.middleware.js';
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import { Review } from './models/review.model.js';
import { SeatReservation } from '../movies/models/seatReservation.model.js';
import { Showtime } from '../movies/models/showtime.model.js';
import { SeatStatus } from '../../constants/enums.js';
import type { AuthRequest } from '../../interfaces/auth.interface.js';
import { parsePage, buildPageEnvelope } from '../../utils/pagination.js';

export const createReview = async (req: AuthRequest, res: Response) => {
  try {
    const { targetId, targetType, rating, comment } = req.body;
    const userId = req.user!.id;

    // Restriction: Only users who have booked can review movies
    if (targetType === 'Movie') {
      // Start from the reviewer's own bookings (small, indexed by userId) rather
      // than every showtime the movie ever had (thousands for a long run).
      const myShowtimeIds = await SeatReservation.distinct('showtimeId', {
        userId,
        status: SeatStatus.BOOKED,
        source: { $ne: 'counter' }, // only real online buyers may review
      });
      const hasBooked = myShowtimeIds.length > 0
        && !!(await Showtime.exists({ _id: { $in: myShowtimeIds }, movieId: targetId }));

      if (!hasBooked) {
        return res.status(403).json({ 
          success: false, 
          message: 'You can only review movies you have booked tickets for.' 
        });
      }
    }

    const review = await Review.create({
      userId,
      targetId,
      targetType,
      rating,
      comment
    });

    res.status(201).json({ success: true, review });
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      return res.status(400).json({ success: false, message: 'You have already reviewed this.' });
    }
    sendError(res, error, req);
  }
};

// GET /api/reviews/:targetId?page=&limit=
export const getReviewsByTarget = async (req: Request, res: Response) => {
  try {
    const targetId = req.params.targetId!;
    const filter = { targetId } as const;
    const page = parsePage(req);
    const sortParam = req.query.sort === 'highest' ? { rating: -1 } : req.query.sort === 'lowest' ? { rating: 1 } : { createdAt: -1 };

    const [reviews, total, agg] = await Promise.all([
      Review.find(filter)
        .populate('userId', 'name username avatar')
        .sort(sortParam as any)
        .skip(page.skip)
        .limit(page.limit)
        .lean(),
      Review.countDocuments(filter),
      Review.aggregate([
        { $match: { targetId: new mongoose.Types.ObjectId(targetId as string) } },
        {
          $facet: {
            stats: [
              {
                $group: {
                  _id: null,
                  avg:   { $avg: '$rating' },
                  count: { $sum: 1 },
                },
              },
            ],
            breakdown: [
              {
                $group: {
                  _id: '$rating',
                  count: { $sum: 1 },
                },
              },
              { $sort: { _id: -1 } },
            ],
          },
        },
      ]),
    ]);

    const statsData = agg[0].stats[0] ?? { avg: 0, count: 0 };
    const breakdown = agg[0].breakdown ?? [];

    res.status(200).json({
      success:    true,
      reviews,
      pagination: buildPageEnvelope(total, page),
      stats:      { 
        averageRating: statsData.avg, 
        totalReviews: statsData.count,
        breakdown
      },
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
