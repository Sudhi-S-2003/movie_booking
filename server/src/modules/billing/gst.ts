import mongoose, { type ClientSession } from 'mongoose';
import { env } from '../../env.js';

/**
 * GST on postpaid invoices (India). Have the rules checked by your accountant.
 *
 *   No PLATFORM_GSTIN configured  → no tax (not GST-registered).
 *   Seller and buyer in the same state, or buyer without a GSTIN (B2C, treated
 *   as the seller's state)        → CGST + SGST, half the rate each.
 *   Different states              → IGST at the full rate.
 *
 * The state is the first two digits of a GSTIN. Amounts are integer micros;
 * the two halves of an intra-state tax are rounded so they always sum to the tax.
 */
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface InvoiceTax {
  rate: number;          // percent, e.g. 18
  kind: 'none' | 'intra' | 'inter';
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  placeOfSupply: string | null; // state code
}

export interface InvoiceParty { name: string; gstin: string | null; address?: string | null }

export const stateOf = (gstin: string | null | undefined): string | null =>
  gstin && GSTIN_RE.test(gstin) ? gstin.slice(0, 2) : null;

export const computeGst = (
  subtotal: number,
  buyerGstin: string | null | undefined,
  sellerGstin: string | null | undefined = env.PLATFORM_GSTIN,
  rate: number = env.GST_RATE_PERCENT,
): InvoiceTax => {
  const sellerState = stateOf(sellerGstin);
  if (!sellerState) return { rate: 0, kind: 'none', cgst: 0, sgst: 0, igst: 0, total: 0, placeOfSupply: null };

  const total = Math.round((subtotal * rate) / 100);
  const buyerState = stateOf(buyerGstin) ?? sellerState;
  if (buyerState === sellerState) {
    const cgst = Math.floor(total / 2);
    return { rate, kind: 'intra', cgst, sgst: total - cgst, igst: 0, total, placeOfSupply: sellerState };
  }
  return { rate, kind: 'inter', cgst: 0, sgst: 0, igst: total, total, placeOfSupply: buyerState };
};

export const sellerParty = (): InvoiceParty => ({
  name: env.PLATFORM_LEGAL_NAME,
  gstin: stateOf(env.PLATFORM_GSTIN) ? env.PLATFORM_GSTIN! : null,
  address: env.PLATFORM_ADDRESS || null,
});

/** Indian financial year label for a date (FY starts 1 April, IST): "2026-27". */
export const financialYear = (at: Date): string => {
  const ist = new Date(at.getTime() + 5.5 * 3_600_000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

/** Next invoice number in sequence for the financial year: INV/2026-27/000001. */
export const nextInvoiceNumber = async (at: Date, session?: ClientSession | null): Promise<string> => {
  const fy = financialYear(at);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database not connected');
  const res = await db.collection<{ _id: string; seq: number }>('counters').findOneAndUpdate(
    { _id: `invoice:${fy}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) },
  );
  return `INV/${fy}/${String(res?.seq ?? 1).padStart(6, '0')}`;
};
