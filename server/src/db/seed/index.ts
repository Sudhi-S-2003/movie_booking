import { performance } from 'node:perf_hooks';
/**
 * Demo data loader.
 *
 *   seed/
 *     index.ts         wipeAndSeed(): drop the database, run every step in order
 *     stagingReset.ts  one-time reset on staging start (RUNNING_ENV=staging)
 *     clear.ts         drop + re-sync indexes
 *     helpers.ts       RNG / logging helpers shared by steps
 *     steps/           one seeder per area (users, movies, chats, chat bots, platform, extras…)
 *     data/            static fixtures the steps read
 */
import { clearDatabase } from './clear.js';
import { seedBotChats } from './steps/botChats.js';
import { seedUsers } from './steps/users.js';
import { seedMovies } from './steps/movies.js';
import { seedTheatresAndScreens } from './steps/theatres.js';
import { seedShowtimes } from './steps/showtimes.js';
import { seedWatchlists, seedReviews } from './steps/watchlistsAndReviews.js';
import { seedBookings } from './steps/bookings.js';
import { seedIssues } from './steps/issues.js';
import { seedHashtagsAndPosts } from './steps/hashtagsAndPosts.js';
import { seedUserFollows } from './steps/userFollows.js';
import { seedChatbots } from './steps/chatbots.js';
import { seedPlatform } from './steps/platform.js';
import { seedChats } from './steps/chats.js';
import { seedExtras } from './steps/extras.js';
import { log, setSeedSize, type SeedSize } from './helpers.js';

/**
 * Drop the whole database and load demo data for every service plus the
 * platform layer (super admin, reseller, wallets, pricing). Requires an open
 * mongoose connection. Used by `npm run seed` and the staging reset.
 */
/** Run a step and log how long it took (so slow steps show up in deploy logs). */
const timed = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
  const started = performance.now();
  const result = await fn();
  console.log(`⏱  ${label}: ${Math.round(performance.now() - started)} ms`);
  return result;
};

/**
 * Steps run in dependency waves; steps inside a wave touch different
 * collections and only read what earlier waves wrote, so they run in parallel.
 *
 *   1  clear → users
 *   2  movies ‖ theatres+screens                (need users / the owner)
 *   3  showtimes                                (needs movies + screens)
 *   4  watchlists ‖ reviews ‖ bookings ‖ issues ‖ posts ‖ follows ‖ chatbots
 *   5  platform                                 (reparents customers under the reseller)
 *   6  chats ‖ bot chat ‖ extras                (need the reseller, the bots, the bookings)
 */
export const wipeAndSeed = async (password: string, size: SeedSize = 'full') => {
  setSeedSize(size);
  log('📦', `Seed size: ${size}`);
  const started = performance.now();
  await timed('clear', () => clearDatabase());
  const users = await timed('users', () => seedUsers(password));
  const owner = users.find((u) => u.permissions?.includes('movies.operate'));
  if (!owner) throw new Error('Theatre owner user missing after seed');

  const [movies, { screens }] = await Promise.all([
    timed('movies', () => seedMovies(users)),
    timed('theatres', () => seedTheatresAndScreens(owner._id)),
  ]);
  const showtimes = await timed('showtimes', () => seedShowtimes(movies, screens));

  await Promise.all([
    timed('watchlists', () => seedWatchlists(users, movies)),
    timed('reviews', () => seedReviews(users, movies)),
    timed('bookings', () => seedBookings(users, showtimes, screens)),
    timed('issues', () => seedIssues(users)),
    timed('posts', () => seedHashtagsAndPosts(users, movies)),
    timed('follows', () => seedUserFollows(users)),
    timed('chatbots', () => seedChatbots()),
  ]);

  await timed('platform', () => seedPlatform(users, password));

  await Promise.all([
    timed('chats', () => seedChats()),
    timed('bot chat', () => seedBotChats()),
    timed('extras', () => seedExtras()),
  ]);
  console.log(`⏱  seed total: ${Math.round(performance.now() - started)} ms`);
};
