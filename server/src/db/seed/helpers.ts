/**
 * Shared helpers for seed modules. Keeping them in one tiny file means every
 * seeder imports the same RNG and logger without creating a circular mess.
 */

export const pick = <T>(arr: readonly T[]): T => {
  const item = arr[Math.floor(Math.random() * arr.length)];
  if (item === undefined) throw new Error('pick() called on empty array');
  return item;
};

export const shuffle = <T>(arr: readonly T[]): T[] =>
  [...arr].sort(() => Math.random() - 0.5);

export const randomInt = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

export const toTag = (s: string) =>
  s.toLowerCase().replace(/\s+/g, '_').replace(/[^\w]/g, '');

export const log = (icon: string, msg: string) => console.log(`${icon}  ${msg}`);

/**
 * How much demo data to create. `full` (local `npm run seed`): 7 days of shows,
 * 60% of them partly booked. `compact` (staging reset default; small cloud CPUs):
 * 3 days, 30% booked — about 60% fewer showtimes and ~80% fewer seat rows.
 * Override with SEED_SIZE=full|compact.
 */
export type SeedSize = 'full' | 'compact';
export const SEED_PROFILES: Record<SeedSize, { showtimeDays: number; bookedShowtimeRatio: number }> = {
  full: { showtimeDays: 7, bookedShowtimeRatio: 0.6 },
  compact: { showtimeDays: 3, bookedShowtimeRatio: 0.3 },
};
let currentSize: SeedSize = 'full';
export const setSeedSize = (size: SeedSize) => { currentSize = size; };
export const seedProfile = () => SEED_PROFILES[currentSize];
