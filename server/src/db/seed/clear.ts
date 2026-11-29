import mongoose from 'mongoose';
import { log } from './helpers.js';

/**
 * Reset the development database. Drops the whole database: platform
 * collections (ledger, audit log) are append-only and refuse row deletes by
 * design, so a full drop is the only clean reset. Never run against production.
 */
export const clearDatabase = async () => {
  log('🗑️', 'Dropping development database...');
  await mongoose.connection.dropDatabase();
  // After a drop there are no stale indexes to remove, so build every model's
  // indexes at once instead of syncIndexes' one-model-at-a-time pass.
  await Promise.all(Object.values(mongoose.connection.models).map((m) => m.createIndexes()));
  log('✅', 'Database reset');
};
