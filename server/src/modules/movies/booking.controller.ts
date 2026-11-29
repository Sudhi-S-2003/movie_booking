import { sendError } from '../../core/http/error.middleware.js';
import type { Request, Response } from 'express';
import { resolveSeatPrices } from './seatPricing.js';
import jwt from 'jsonwebtoken';
import { env } from '../../env.js';
import { Showtime } from './models/showtime.model.js';
import { Types } from 'mongoose';
import { SeatReservation } from './models/seatReservation.model.js';
import { SeatStatus } from '../../constants/enums.js';
import { emitSeatEvent } from '../../socket/index.js';
import type { AuthRequest } from '../../interfaces/auth.interface.js';
import { parsePage, buildPageEnvelope } from '../../utils/pagination.js';
import { notificationService } from '../notifications/notification.service.js';
import { getParam, getQueryParam } from '../../utils/params.utils.js';
import { safeEqual } from '../../utils/signature.util.js';

export const getShowtimeDetails = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    if (!id || typeof id !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid showtime ID' });
    }

    const showtime = await Showtime.findById(id)
      .populate('movieId')
      .populate('screenId')
      .populate('theatreId');

    if (!showtime) {
      return res.status(404).json({ success: false, message: 'Showtime not found' });
    }

    // Fetch all active reservations (Locked or Booked)
    const reservations = await SeatReservation.find({ showtimeId: id as any });

    res.status(200).json({
      success: true,
      showtime,
      reservations: reservations.map(r => ({
        seatId: r.seatId,
        status: r.status,
        expiresAt: r.expiresAt
      }))
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const getShowtimesByMovie = async (req: Request, res: Response) => {
  try {
    const { movieId } = req.params;
    const { city, date, q } = req.query;
    const pageParams = parsePage(req, 20); // Default 20 showtimes per page

    if (!movieId || typeof movieId !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid movie ID' });
    }

    const match: any = { 
      movieId: new Types.ObjectId(movieId),
      isActive: true 
    };

    if (date && typeof date === 'string') {
      const startOfDay = new Date(date);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(date);
      endOfDay.setHours(23, 59, 59, 999);
      match.startTime = { $gte: startOfDay, $lte: endOfDay };
    }

    const pipeline: any[] = [
      { $match: match },
      {
        $lookup: {
          from: 'theatres',
          localField: 'theatreId',
          foreignField: '_id',
          as: 'theatre'
        }
      },
      { $unwind: '$theatre' },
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

    // Filter by city (exact or fuzzy)
    if (city && typeof city === 'string') {
      pipeline.push({
        $match: { 'theatre.city': { $regex: new RegExp(`^${city}$`, 'i') } }
      });
    }

    // Filter by search query (Theatre Name or City)
    if (q && typeof q === 'string') {
      pipeline.push({
        $match: {
          $or: [
            { 'theatre.name': { $regex: q, $options: 'i' } },
            { 'theatre.city': { $regex: q, $options: 'i' } }
          ]
        }
      });
    }

    pipeline.push({ $sort: { startTime: 1 } });

    // Handle Pagination in aggregation
    const countPipeline = [...pipeline, { $count: 'total' }];
    
    pipeline.push({ $skip: pageParams.skip });
    pipeline.push({ $limit: pageParams.limit });

    pipeline.push({
      $project: {
        _id: 1,
        movieId: 1,
        theatreId: '$theatre',
        screenId: '$screen',
        startTime: 1,
        endTime: 1,
        format: 1,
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

export const lockSeat = async (req: AuthRequest, res: Response) => {
  try {
    const { showtimeId, seatId, seatIds } = req.body ?? {};
    const userId = req.user!.id;

    // Support both single seat and bulk: seatIds = ['A-1','A-2'] or seatId = 'A-1'.
    const requested: string[] = Array.isArray(seatIds)
      ? seatIds.filter((s: unknown): s is string => typeof s === 'string').slice(0, 20)
      : typeof seatId === 'string' ? [seatId] : [];
    if (requested.length === 0 || typeof showtimeId !== 'string') {
      return res.status(400).json({ success: false, message: 'No seats provided' });
    }

    // Prices come from the showtime/screen configuration, never the client.
    const prices = await resolveSeatPrices(showtimeId, requested);
    if (!prices) {
      return res.status(400).json({ success: false, message: 'Showtime unavailable or seat does not exist' });
    }
    const seatsToLock = requested.map((id) => ({ id, price: prices.get(id)! }));

    if (seatsToLock.length === 0) {
      return res.status(400).json({ success: false, message: 'No seats provided' });
    }

    // Check if any seat is already reserved
    const existingIds = seatsToLock.map(s => s.id);
    const existing = await SeatReservation.find({ showtimeId, seatId: { $in: existingIds } });
    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Some seats are already locked or booked',
        conflicting: existing.map(e => e.seatId),
      });
    }

    // Create locks
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const reservations = await SeatReservation.insertMany(
      seatsToLock.map(s => ({
        showtimeId,
        userId,
        seatId: s.id,
        price: s.price,
        status: SeatStatus.LOCKED,
        expiresAt,
      }))
    );

    // Broadcast real-time lock
    seatsToLock.forEach(s => {
      emitSeatEvent(String(showtimeId as string), 'seat_locked', { seatId: s.id, status: SeatStatus.LOCKED });
    });

    res.status(201).json({ success: true, reservations });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const unlockSeat = async (req: AuthRequest, res: Response) => {
  try {
    const { showtimeId, seatId, seatIds } = req.body;
    const userId = req.user!.id;

    // Support both single seat and bulk
    const seatsToUnlock: string[] = Array.isArray(seatIds) ? seatIds : seatId ? [seatId] : [];

    if (seatsToUnlock.length === 0) {
      return res.status(400).json({ success: false, message: 'No seats provided' });
    }

    const result = await SeatReservation.deleteMany({
      showtimeId,
      seatId: { $in: seatsToUnlock },
      userId,
      status: SeatStatus.LOCKED,
    });

    // Broadcast release for each seat
    seatsToUnlock.forEach(sid => {
      emitSeatEvent(String(showtimeId), 'seat_released', { seatId: sid });
    });

    res.status(200).json({ success: true, message: `${result.deletedCount} seat(s) unlocked`, unlockedCount: result.deletedCount });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const confirmBooking = async (req: AuthRequest, res: Response) => {
  try {
    const { reservationIds } = req.body;
    const ids = Array.isArray(reservationIds) ? reservationIds : [reservationIds];

    // Find reservations first to get showtimeId and seatIds for broadcasting
    const lockedReservations = await SeatReservation.find({
      _id: { $in: ids },
      userId: req.user!.id,
      status: SeatStatus.LOCKED,
    });

    if (lockedReservations.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid locked seats found to book' });
    }

    // Update to BOOKED
    await SeatReservation.updateMany(
      { _id: { $in: ids }, userId: req.user!.id, status: SeatStatus.LOCKED },
      { status: SeatStatus.BOOKED, $unset: { expiresAt: 1 } }
    );

    // Broadcast booked status to the showtime room
    const showtimeId = lockedReservations[0]!.showtimeId.toString();
    const seatIds = lockedReservations.map(r => r.seatId);
    seatIds.forEach(seatId => {
      emitSeatEvent(String(showtimeId), 'seat_booked', { seatId, status: SeatStatus.BOOKED });
    });

    // Notify admins about the new booking
    notificationService.notifyAdmins(
      'New Movie Booking!',
      `User ${req.user!.name} just booked ${seatIds.length} seat(s).`
    );

    res.status(200).json({ success: true, message: 'Booking confirmed successfully' });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

// Beacon endpoint for page close/reload — authenticates via body token instead of header
// Supports both single seatId and bulk seatIds
export const unlockSeatBeacon = async (req: Request, res: Response) => {
  try {
    const { showtimeId, seatId, seatIds, token } = req.body;
    if (!showtimeId || !token) {
      return res.status(400).json({ success: false });
    }

    const seatsToUnlock: string[] = Array.isArray(seatIds) ? seatIds : seatId ? [seatId] : [];
    if (seatsToUnlock.length === 0) {
      return res.status(400).json({ success: false });
    }

    // Verify token manually
    const decoded = jwt.verify(token, env.JWT_SECRET) as { id: string };
    const userId = decoded.id;

    await SeatReservation.deleteMany({
      showtimeId,
      seatId: { $in: seatsToUnlock },
      userId,
      status: SeatStatus.LOCKED,
    });

    seatsToUnlock.forEach(sid => {
      emitSeatEvent(String(showtimeId), 'seat_released', { seatId: sid });
    });

    res.status(200).json({ success: true });
  } catch {
    res.status(200).json({ success: false });
  }
};

export const getPublicTicket = async (req: Request, res: Response) => {
  try {
    const id = getParam(req, 'id');
    const sig = getQueryParam(req, 'sig');

    if (!id || !sig) {
      return res.status(400).json({ success: false, message: 'Missing parameters' });
    }

    // Simple signature check: hash(id + secret)
    const crypto = await import('crypto');
    const expectedSig = crypto
      .createHmac('sha256', env.JWT_SECRET)
      .update(id)
      .digest('hex');

    if (!safeEqual(sig, expectedSig)) {
      return res.status(403).json({ success: false, message: 'Invalid signature' });
    }

    const booking = await SeatReservation.findById(id)
      .populate({
        path: 'showtimeId',
        populate: [
          { path: 'movieId' },
          { path: 'theatreId' },
          { path: 'screenId' }
        ]
      });

    // Box-office tickets are the theatre's paper tickets; they have no public online ticket.
    if (!booking || booking.status !== SeatStatus.BOOKED || booking.source === 'counter') {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    // A purchase is one reservation per seat; a ticket covers the whole purchase
    // (same payment transaction, or — for older bookings — the same buyer and show).
    const siblingsFilter: Record<string, unknown> = booking.transactionId
      ? { transactionId: booking.transactionId, status: SeatStatus.BOOKED }
      : { userId: booking.userId, showtimeId: (booking.showtimeId as unknown as { _id: unknown })._id, status: SeatStatus.BOOKED, source: { $ne: 'counter' } };
    const siblings = await SeatReservation.find(siblingsFilter).select('seatId price').lean();
    const seats = siblings.map((s) => s.seatId).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const total = siblings.reduce((sum, s) => sum + s.price, 0);

    res.status(200).json({
      success: true,
      booking,
      seats,
      total,
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};

export const getMyBookings = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    // Online purchases only: box-office (counter) sales belong to the theatre, not the account that recorded them.
    const filter = { userId, status: SeatStatus.BOOKED, source: { $ne: 'counter' } };
    const page = parsePage(req);
    const [bookings, total] = await Promise.all([
      SeatReservation.find(filter).populate({
        path: 'showtimeId',
        populate: [{ path: 'movieId' }, { path: 'theatreId' }, { path: 'screenId' }]
      }).sort({ createdAt: -1 }).skip(page.skip).limit(page.limit),
      SeatReservation.countDocuments(filter),
    ]);

    const crypto = await import('crypto');
    const bookingsWithSigs = bookings.map(b => {
      const bId = b._id.toString();
      const sig = crypto.createHmac('sha256', env.JWT_SECRET).update(bId).digest('hex');
      return { ...b.toObject(), signature: sig };
    });

    res.status(200).json({
      success: true,
      bookings: bookingsWithSigs,
      pagination: buildPageEnvelope(total, page),
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
