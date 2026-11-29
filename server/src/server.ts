import { env } from './env.js';
import http from 'http';
import mongoose from 'mongoose';
import app, { markAppReady } from './app.js';
import { initSocket } from './socket/index.js';
import { User } from './models/user.model.js';
import { Session } from './modules/auth/models/session.model.js';
import { syncCatalog } from './modules/catalog/entitlement.service.js';
import { bootstrapSuperAdmin } from './modules/platform/superAdmin.bootstrap.js';
import { ensureUnlimitedWallet } from './modules/billing/billingAccount.service.js';
import { ensureConfiguredChatKey } from './modules/apiKeys/apiKey.bootstrap.js';
import { startBillingScheduler, stopBillingScheduler } from './modules/billing/billingJobs.js';
import { UserRole } from './constants/enums.js';
import { runStagingResetOnce } from './db/seed/stagingReset.js';
import { warmWebhookQueue } from './modules/webhooks/webhook.queue.js';
import { startOutboxDispatcher, stopOutboxDispatcher } from './modules/webhooks/webhook.dispatcher.js';

const server = http.createServer(app);
initSocket(server);

/** One-time platform setup that must finish before serving traffic. */
const prepare = async () => {
  // Staging only, once per STAGING_RESET_ID: wipe + reseed demo data.
  await runStagingResetOnce();
  await mongoose.connection.syncIndexes();
  warmWebhookQueue();
  // In-process fallback for the webhook outbox (the worker runs one too).
  startOutboxDispatcher();
  await syncCatalog();
  await bootstrapSuperAdmin();
  const root = await User.findOne({ role: UserRole.SUPER_ADMIN, isProtected: true }).select('_id');
  if (root) {
    await ensureUnlimitedWallet(root._id);
    await ensureConfiguredChatKey(root._id);
  }
  // Presence flags from a previous process are stale.
  await Promise.all([User.updateMany({}, { isOnline: false }), Session.updateMany({}, { isOnline: false })]);
};

mongoose
  .connect(env.MONGODB_URI)
  .then(async () => {
    console.log('✅ Connected to MongoDB');
    // Open the port first so the host sees a live service, then do startup
    // work; requests get 503 "starting" until markAppReady() (see app.ts).
    await new Promise<void>((resolve) => server.listen(env.PORT, resolve));
    console.log(`🔌 Listening on port ${env.PORT}, preparing...`);
    await prepare();
    markAppReady();
    console.log(`🚀 Server running on port ${env.PORT}`);
    // Hourly billing (close cycles, auto-pay, reminders, overdue freeze). Also
    // runs in the worker; a DB lock keeps it to one process per hour.
    startBillingScheduler();

    const shutdown = async () => {
      console.log('\n🔄 Shutting down...');
      server.close();
      stopBillingScheduler();
      stopOutboxDispatcher();
      await mongoose.disconnect();
      process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  })
  .catch((err) => {
    console.error('❌ Startup failed:', err);
    process.exit(1);
  });
