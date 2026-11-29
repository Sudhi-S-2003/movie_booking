import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, actorOf, ok, parse } from '../../core/http/handler.js';
import { Errors } from '../../core/http/errors.js';
import { withTransaction } from '../../db/transaction.js';
import { audit } from '../audit/audit.service.js';
import { emitSeatEvent } from '../../socket/index.js';
import type { SeatEvent } from '../../socket/events.js';
import { SeatStatus } from '../../constants/enums.js';
import { SeatReservation } from './models/seatReservation.model.js';
import { Showtime } from './models/showtime.model.js';
import { resolveSeatPrices } from './seatPricing.js';
import { ownsShowtime } from './ownership.js';

/*
 * Box office (counter sales).
 *
 * Theatres also sell tickets at their own counter. Recording those sales here
 * marks the seats as sold for everyone, so online customers can't book a seat
 * that was already sold in person. Sales are atomic (all seats or none),
 * priced by the same server rules as online bookings, and can be voided.
 */

const saleBody = z.object({
  seatIds: z.array(z.string().regex(/^[A-Z]{1,3}-\d{1,3}$/, 'Invalid seat')).min(1).max(50),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(20).optional(),
  paymentMethod: z.enum(['cash', 'card', 'upi', 'other']).default('cash'),
  note: z.string().trim().max(200).optional(),
});

const showtimeParam = (req: Request) => {
  const id = req.params.id;
  if (typeof id !== 'string') throw Errors.badRequest('Invalid showtime');
  return id;
};

/** Live seat updates are best-effort: the sale is already committed when this runs. */
const broadcast = (showtimeId: string, events: ReadonlyArray<readonly ['seat_booked' | 'seat_released', SeatEvent]>) => {
  for (const [name, payload] of events) emitSeatEvent(showtimeId, name, payload);
};

const assertOwns = async (req: Request, showtimeId: string) => {
  if (!(await ownsShowtime(req, showtimeId))) throw Errors.notFound('Showtime');
};

/** POST /api/operations/showtimes/:id/counter-sales */
export const createCounterSale = asyncHandler(async (req: Request, res: Response) => {
  const showtimeId = showtimeParam(req);
  await assertOwns(req, showtimeId);
  const body = parse(saleBody, req.body);
  const seatIds = [...new Set(body.seatIds)];

  const showtime = await Showtime.findById(showtimeId).select("startTime endTime isActive").lean();
  if (!showtime?.isActive) throw Errors.badRequest('This show is not active');
  const ends = showtime.endTime ?? showtime.startTime;
  if (ends && new Date(ends).getTime() < Date.now()) throw Errors.badRequest('This show has already ended');

  const prices = await resolveSeatPrices(showtimeId, seatIds);
  if (!prices) throw Errors.badRequest('One or more seats do not exist on this screen');

  const actor = actorOf(req);
  const transactionId = `ctr_${randomUUID()}`;

  const created = await withTransaction(async (session) => {
    // Locks past their expiry may not be swept by the TTL monitor yet: clear them.
    await SeatReservation.deleteMany(
      { showtimeId, seatId: { $in: seatIds }, status: SeatStatus.LOCKED, expiresAt: { $lt: new Date() } },
      { session },
    );
    const taken = await SeatReservation.find({ showtimeId, seatId: { $in: seatIds } }).select('seatId status').session(session).lean();
    if (taken.length) {
      throw Errors.conflict(`Already taken: ${taken.map((t) => t.seatId).sort().join(', ')}`);
    }
    const counter = {
      paymentMethod: body.paymentMethod,
      ...(body.customerName ? { customerName: body.customerName } : {}),
      ...(body.customerPhone ? { customerPhone: body.customerPhone } : {}),
      ...(body.note ? { note: body.note } : {}),
    };
    const docs = await SeatReservation.insertMany(
      seatIds.map((seatId) => ({ showtimeId, userId: actor._id, seatId, price: prices.get(seatId)!, status: SeatStatus.BOOKED, transactionId, source: 'counter', counter })),
      { session },
    );
    await audit(req, { action: 'boxoffice.sale', targetType: 'showtime', targetId: showtimeId, changes: { transactionId, seatIds, paymentMethod: body.paymentMethod } }, session);
    return docs;
  });

  broadcast(showtimeId, seatIds.map((seatId) => ['seat_booked', { seatId, status: SeatStatus.BOOKED }] as const));

  const total = created.reduce((sum, r) => sum + r.price, 0);
  ok(res, { transactionId, seatIds, total, paymentMethod: body.paymentMethod }, 201);
});

/** GET /api/operations/showtimes/:id/counter-sales — sales grouped by receipt, newest first. */
export const listCounterSales = asyncHandler(async (req: Request, res: Response) => {
  const showtimeId = showtimeParam(req);
  await assertOwns(req, showtimeId);
  const rows = await SeatReservation.find({ showtimeId, source: 'counter' }).sort({ createdAt: -1 }).lean();
  const sales = new Map<string, { transactionId: string; seatIds: string[]; total: number; createdAt: Date; counter: unknown }>();
  for (const r of rows) {
    const key = r.transactionId ?? String(r._id);
    const s = sales.get(key) ?? { transactionId: key, seatIds: [], total: 0, createdAt: (r as unknown as { createdAt: Date }).createdAt, counter: r.counter };
    s.seatIds.push(r.seatId);
    s.total += r.price;
    sales.set(key, s);
  }
  const list = [...sales.values()].map((s) => ({ ...s, seatIds: s.seatIds.sort() }));
  const summary = { tickets: rows.length, revenue: list.reduce((sum, s) => sum + s.total, 0), sales: list.length };
  ok(res, { sales: list, summary });
});

/** DELETE /api/operations/counter-sales/:transactionId — void a box-office sale and free its seats. */
export const voidCounterSale = asyncHandler(async (req: Request, res: Response) => {
  const transactionId = req.params.transactionId;
  if (typeof transactionId !== 'string' || !transactionId.startsWith('ctr_')) throw Errors.notFound('Sale');
  const rows = await SeatReservation.find({ transactionId, source: 'counter' }).select('showtimeId seatId').lean();
  const first = rows[0];
  if (!first) throw Errors.notFound('Sale');
  const showtimeId = String(first.showtimeId);
  await assertOwns(req, showtimeId);

  await withTransaction(async (session) => {
    await SeatReservation.deleteMany({ transactionId, source: 'counter' }, { session });
    await audit(req, { action: 'boxoffice.void', targetType: 'showtime', targetId: showtimeId, changes: { transactionId, seatIds: rows.map((r) => r.seatId) } }, session);
  });

  broadcast(showtimeId, rows.map((r) => ['seat_released', { seatId: r.seatId }] as const));
  ok(res, { voided: rows.length });
});
