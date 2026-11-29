import mongoose from 'mongoose';
import { BillingAccount, Invoice } from './billing.models.js';
import { AccountState, InvoiceStatus } from './billing.constants.js';

/**
 * After an invoice is paid: lift an automatic 'overdue' freeze once no overdue
 * invoice remains. A 'manual' (staff) freeze is never lifted here.
 */
export const unfreezeIfSettled = async (user: unknown, session?: mongoose.ClientSession | null) => {
  const userId = new mongoose.Types.ObjectId(String(user));
  const stillOverdue = await Invoice.exists({ userId, status: InvoiceStatus.ISSUED, dueAt: { $lte: new Date() } }).session(session ?? null);
  if (stillOverdue) return;
  await BillingAccount.updateOne(
    { userId, state: AccountState.FROZEN, frozenReason: 'overdue' },
    { $set: { state: AccountState.ACTIVE, frozenReason: null } },
    session ? { session } : {},
  );
};
