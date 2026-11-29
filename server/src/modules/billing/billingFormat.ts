import { MICROS_PER_UNIT } from './billing.constants.js';

/** Micros → "₹12.50" (small amounts keep enough decimals to be meaningful). For notifications and invoices. */
export const formatMicros = (micros: number): string => {
  const value = micros / MICROS_PER_UNIT;
  const abs = Math.abs(value);
  const digits = abs > 0 && abs < 1 ? 6 : 2; // exact below ₹1 (whole micros)
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value);
};
