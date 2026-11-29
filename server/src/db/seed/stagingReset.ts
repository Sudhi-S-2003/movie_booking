import mongoose from 'mongoose';
import { env } from '../../env.js';
import { wipeAndSeed } from './index.js';

const COLLECTION = 'maintenance_runs';

/**
 * One-time staging reset. When RUNNING_ENV=staging, the first start against
 * a database wipes every collection and reseeds demo data, then records
 * STAGING_RESET_ID so later restarts skip it. To reset again, deploy with a
 * new STAGING_RESET_ID (e.g. "2026-11-28"). Never runs outside staging.
 */
export const runStagingResetOnce = async (): Promise<boolean> => {
  if (env.RUNNING_ENV !== 'staging') return false;
  const key = `staging-reset:${env.STAGING_RESET_ID}`;
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database not connected');
  const done = await db.collection(COLLECTION).findOne({ key });
  if (done) {
    console.log(`ℹ️  Staging reset "${env.STAGING_RESET_ID}" already ran on ${new Date(done.ranAt).toISOString()}; skipping. Set a new STAGING_RESET_ID to reset again.`);
    return false;
  }

  // Full reset: dropDatabase removes every collection, document and index
  // (including indexes from old schemas), then syncIndexes rebuilds the
  // current ones before the seed writes anything.
  console.warn(`⚠️  RUNNING_ENV=staging: dropping the whole database and reseeding (reset id "${env.STAGING_RESET_ID}")`);
  const started = Date.now();
  await wipeAndSeed(env.SEED_USER_PASSWORD, env.SEED_SIZE ?? 'compact'); // small cloud CPUs: less demo volume
  // Written after the wipe (dropDatabase would remove it otherwise).
  await db.collection(COLLECTION).updateOne({ key }, { $set: { key, ranAt: new Date() } }, { upsert: true });
  console.log(`✅ Staging reset complete in ${Math.round((Date.now() - started) / 1000)}s`);
  return true;
};
