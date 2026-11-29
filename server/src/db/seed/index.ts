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

/**
 * Drop the whole database and load demo data for every service plus the
 * platform layer (super admin, reseller, wallets, pricing). Requires an open
 * mongoose connection. Used by `npm run seed` and the staging reset.
 */
export const wipeAndSeed = async (password: string) => {
  await clearDatabase();

  const users = await seedUsers(password);
  const owner = users.find((u) => u.permissions?.includes('movies.operate'));
  if (!owner) throw new Error('Theatre owner user missing after seed');

  const movies = await seedMovies(users);
  const { screens } = await seedTheatresAndScreens(owner._id);
  const showtimes = await seedShowtimes(movies, screens);
  await seedWatchlists(users, movies);
  await seedReviews(users, movies);
  await seedBookings(users, showtimes, screens);
  await seedIssues(users);
  await seedHashtagsAndPosts(users, movies);
  await seedUserFollows(users);
  await seedChatbots();
  await seedPlatform(users, password);
  await seedChats();
  await seedBotChats();
  await seedExtras();
};
