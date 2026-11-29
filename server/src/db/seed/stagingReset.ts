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
  if (await db.collection(COLLECTION).findOne({ key })) return false;

  console.warn(`⚠️  RUNNING_ENV=staging: wiping and reseeding the database (reset id "${env.STAGING_RESET_ID}")`);
  await wipeAndSeed(env.SEED_USER_PASSWORD);
  // Written after the wipe (dropDatabase would remove it otherwise).
  await db.collection(COLLECTION).updateOne({ key }, { $set: { key, ranAt: new Date() } }, { upsert: true });
  console.log('✅ Staging reset complete');
  return true;
};
