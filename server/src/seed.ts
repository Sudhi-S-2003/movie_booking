import { env } from './env.js';
import mongoose from 'mongoose';
import { wipeAndSeed } from './db/seed/index.js';

/**
 * Development seed: WIPES the database, then loads demo data for every
 * service plus the platform layer (super admin, reseller, wallets, pricing).
 *
 *   npm run seed
 *
 * Demo account password: SEED_USER_PASSWORD (default "Demo@12345").
 * Super admin: SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD from .env.
 */
const run = async () => {
  if (env.NODE_ENV === 'production' && env.RUNNING_ENV !== 'staging' && !process.argv.includes('--i-know-this-wipes-production')) {
    console.error('❌ Refusing to seed: this is production and seeding drops the whole database.');
    process.exit(1);
  }
  try {
    console.log(`🚀  Connecting to ${env.MONGODB_URI.replace(/\/\/[^@]*@/, '//***@')}`);
    await mongoose.connect(env.MONGODB_URI);
    await wipeAndSeed(env.SEED_USER_PASSWORD, env.SEED_SIZE ?? 'full');
    console.log('🎉  Seeding complete.');
    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('❌ Seeding failed:', error);
    process.exit(1);
  }
};

void run();
