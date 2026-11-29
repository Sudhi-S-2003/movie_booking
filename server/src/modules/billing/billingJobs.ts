import mongoose from 'mongoose';
import { BillingAccount, Invoice } from './billing.models.js';
import { AccountState, InvoicePaymentMethod, InvoiceStatus } from './billing.constants.js';
import { generateDueInvoices, payInvoice } from './invoice.service.js';
import { User } from '../../models/user.model.js';
import { notificationService } from '../notifications/notification.service.js';
import { formatMicros } from './billingFormat.js';

/**
 * The hourly billing job. Runs in the API server AND the worker (whichever is
 * deployed); a short-lived lock in `job_locks` makes sure only one process
 * runs it per hour.
 *
 *   1. close postpaid cycles that are due  → invoices (the bill resets to 0)
 *   2. auto-pay unpaid invoices from the wallet when it has enough money
 *      (also catches a later top-up)
 *   3. remind once, REMINDER_DAYS before the due date
 *   4. overdue → freeze spending (reason 'overdue'); paying lifts it
 *      automatically (billingFreeze.unfreezeIfSettled), a staff freeze is never lifted here
 */
const RUN_EVERY_MS = 60 * 60 * 1000;
const LOCK_MS = 50 * 60 * 1000;
const REMINDER_DAYS = 3;
const BATCH = 500;

const notify = (userId: unknown, title: string, message: string) => {
  try { notificationService.notifyUser(String(userId), title, message); } catch { /* sockets absent */ }
};

/** Pay every unpaid invoice the wallet can cover now, oldest due first. */
const autoPayFromWallets = async (): Promise<number> => {
  let paid = 0;
  const due = await Invoice.find({ status: InvoiceStatus.ISSUED }).sort({ dueAt: 1 }).limit(BATCH).select('_id userId total number').lean();
  for (const inv of due) {
    const account = await BillingAccount.findOne({ userId: inv.userId }).select('balance isUnlimited').lean();
    if (!account || account.isUnlimited || account.balance < inv.total) continue;
    const customer = await User.findById(inv.userId);
    if (!customer) continue;
    try {
      // The customer pays their own invoice from their own wallet.
      await payInvoice(null as never, customer as never, String(inv._id), InvoicePaymentMethod.WALLET);
      paid += 1;
      notify(inv.userId, 'Invoice paid', `Invoice ${inv.number} (${formatMicros(inv.total)}) was paid from your wallet.`);
    } catch (err) {
      console.warn(`[billing] auto-pay ${inv.number} failed:`, (err as Error).message);
    }
  }
  return paid;
};

/** One reminder per invoice, REMINDER_DAYS before it is due. */
const sendReminders = async (now: Date): Promise<number> => {
  const soon = new Date(now.getTime() + REMINDER_DAYS * 86_400_000);
  const rows = await Invoice.find({ status: InvoiceStatus.ISSUED, dueAt: { $gt: now, $lte: soon }, reminderSentAt: { $exists: false } })
    .limit(BATCH).select('_id userId total number dueAt').lean();
  for (const inv of rows) {
    notify(inv.userId, 'Invoice due soon', `Invoice ${inv.number} for ${formatMicros(inv.total)} is due on ${inv.dueAt.toDateString()}.`);
    await Invoice.updateOne({ _id: inv._id }, { $set: { reminderSentAt: now } });
  }
  return rows.length;
};

/** Overdue invoices freeze spending until paid (reason 'overdue'). */
const freezeOverdue = async (now: Date): Promise<number> => {
  const rows = await Invoice.find({ status: InvoiceStatus.ISSUED, dueAt: { $lte: now }, overdueAt: { $exists: false } })
    .limit(BATCH).select('_id userId total number').lean();
  for (const inv of rows) {
    await Invoice.updateOne({ _id: inv._id }, { $set: { overdueAt: now } });
    // Never overwrite a staff freeze; only freeze active accounts.
    await BillingAccount.updateOne(
      { userId: inv.userId, state: AccountState.ACTIVE, isUnlimited: { $ne: true } },
      { $set: { state: AccountState.FROZEN, frozenReason: 'overdue' } },
    );
    notify(inv.userId, 'Invoice overdue', `Invoice ${inv.number} for ${formatMicros(inv.total)} is overdue. Spending is paused until it is paid.`);
  }
  return rows.length;
};

export const runBillingJobs = async (now = new Date()) => {
  const cycles = await generateDueInvoices(now);
  const autoPaid = await autoPayFromWallets();
  const reminded = await sendReminders(now);
  const frozen = await freezeOverdue(now);
  return { ...cycles, autoPaid, reminded, frozen };
};

/** Take the hourly lock; false when another process holds it. */
const takeLock = async (now: Date): Promise<boolean> => {
  const db = mongoose.connection.db;
  if (!db) return false;
  try {
    const res = await db.collection<{ _id: string; lockedUntil: Date }>('job_locks').findOneAndUpdate(
      { _id: 'billing', lockedUntil: { $lte: now } },
      { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
      { upsert: true, returnDocument: 'after' },
    );
    return !!res;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false; // held by someone else
    throw err;
  }
};

let timer: NodeJS.Timeout | null = null;

export const startBillingScheduler = () => {
  if (timer || process.env.NODE_ENV === 'test') return;
  const tick = async () => {
    const now = new Date();
    try {
      if (!(await takeLock(now))) return;
      const r = await runBillingJobs(now);
      if (r.issued || r.autoPaid || r.reminded || r.frozen) {
        console.log(`🧾 Billing: ${r.issued} invoice(s) issued, ${r.autoPaid} auto-paid, ${r.reminded} reminder(s), ${r.frozen} frozen as overdue`);
      }
    } catch (err) {
      console.error('[billing] job failed:', err);
    }
  };
  void tick();
  timer = setInterval(() => void tick(), RUN_EVERY_MS);
  timer.unref?.();
};

export const stopBillingScheduler = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
