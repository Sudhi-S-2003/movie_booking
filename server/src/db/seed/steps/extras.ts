import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { User } from '../../../models/user.model.js';
import { saveDraft, publishDraft } from '../../../modules/theme/theme.service.js';
import { DEFAULT_THEME } from '../../../modules/theme/theme.schema.js';
import { Showtime } from '../../../modules/movies/models/showtime.model.js';
import { Theatre } from '../../../modules/movies/models/theatre.model.js';
import { SeatReservation } from '../../../modules/movies/models/seatReservation.model.js';
import { resolveSeatPrices } from '../../../modules/movies/seatPricing.js';
import { SeatStatus } from '../../../constants/enums.js';
import { log } from '../helpers.js';

/** Demo reseller portal gets its own published theme (shows per-reseller branding). */
const seedResellerTheme = async () => {
  const reseller = await User.findOne({ username: 'demo_reseller' }).select('_id').lean();
  if (!reseller) return;
  const ownerId = String(reseller._id);
  await saveDraft(ownerId, reseller._id, {
    ...DEFAULT_THEME,
    brand: { ...DEFAULT_THEME.brand, siteName: 'Demo Telecom', tagline: 'Movies, chat and more for Demo Telecom customers' },
    colors: { ...DEFAULT_THEME.colors, primary: '#10b981', buttonBackground: '#059669', accent: '#14b8a6' },
    appearance: { ...DEFAULT_THEME.appearance, radius: 'large', buttonStyle: 'pill' },
    hero: { ...DEFAULT_THEME.hero, title: 'Welcome to Demo Telecom', subtitle: 'Sign in to book movies and chat with friends.' },
  });
  await publishDraft(ownerId, reseller._id);
};

/** A couple of box-office (counter) sales on the theatre owner's next show. */
const seedCounterSales = async () => {
  const owner = await User.findOne({ username: 'grand_owner' }).select('_id').lean();
  if (!owner) return;
  const theatreIds = (await Theatre.find({ ownerId: owner._id }).select('_id').lean()).map((t) => t._id);
  const show = await Showtime.findOne({ theatreId: { $in: theatreIds }, startTime: { $gt: new Date() }, isActive: true }).sort({ startTime: 1 }).lean();
  if (!show) return;

  const sales: { seats: string[]; method: 'cash' | 'upi'; name?: string }[] = [
    { seats: ['A-3', 'A-4'], method: 'cash', name: 'Walk-in' },
    { seats: ['B-7'], method: 'upi' },
  ];
  for (const sale of sales) {
    const taken = await SeatReservation.countDocuments({ showtimeId: show._id, seatId: { $in: sale.seats } });
    if (taken) continue;
    const prices = await resolveSeatPrices(String(show._id), sale.seats);
    if (!prices) continue;
    const transactionId = `ctr_${randomUUID()}`;
    await SeatReservation.insertMany(sale.seats.map((seatId) => ({
      showtimeId: show._id, userId: owner._id as mongoose.Types.ObjectId, seatId, price: prices.get(seatId)!,
      status: SeatStatus.BOOKED, transactionId, source: 'counter',
      counter: { paymentMethod: sale.method, ...(sale.name ? { customerName: sale.name } : {}) },
    })));
  }
};

/** Demo data for features that sit on top of the platform layer. */
export const seedExtras = async () => {
  log('✨', 'Seeding extras: reseller theme, box-office sales...');
  await seedResellerTheme();
  await seedCounterSales();
  log('✅', 'Extras seeded');
};
