import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeGst, financialYear, stateOf } from '../src/modules/billing/gst.js';

// Format-valid sample GSTINs (state codes 29 Karnataka, 32 Kerala).
const KA = '29ABCDE1234F1Z5';
const KA2 = '29PQRST6789K1Z2';
const KL = '32ABCDE1234F1Z5';

test('state code comes from a valid GSTIN only', () => {
  assert.equal(stateOf(KA), '29');
  assert.equal(stateOf('not-a-gstin'), null);
  assert.equal(stateOf(null), null);
});

test('no seller GSTIN → no tax', () => {
  const t = computeGst(1_000_000, KA, null, 18);
  assert.deepEqual([t.kind, t.total], ['none', 0]);
});

test('same state → CGST + SGST, halves add up exactly', () => {
  const t = computeGst(1_000_001, KA2, KA, 18); // 18% of 1,000,001 micros = 180,000.18 → 180,000
  assert.equal(t.kind, 'intra');
  assert.equal(t.total, 180_000);
  assert.equal(t.cgst + t.sgst, t.total);
  assert.equal(t.igst, 0);
  assert.equal(t.placeOfSupply, '29');
});

test('odd tax splits without losing a micro', () => {
  const t = computeGst(5, KA2, KA, 18); // 0.9 → 1 micro
  assert.equal(t.total, 1);
  assert.equal(t.cgst + t.sgst, 1);
});

test('different states → IGST, place of supply is the buyer state', () => {
  const t = computeGst(2_000_000, KL, KA, 18);
  assert.deepEqual([t.kind, t.igst, t.cgst, t.sgst, t.placeOfSupply], ['inter', 360_000, 0, 0, '32']);
});

test('buyer without GSTIN (B2C) → treated as seller state', () => {
  const t = computeGst(1_000_000, null, KA, 18);
  assert.equal(t.kind, 'intra');
});

test('Indian financial year starts on 1 April (IST)', () => {
  assert.equal(financialYear(new Date('2026-03-31T18:00:00Z')), '2025-26'); // 31 Mar 23:30 IST
  assert.equal(financialYear(new Date('2026-03-31T18:31:00Z')), '2026-27'); // 1 Apr 00:01 IST
  assert.equal(financialYear(new Date('2026-11-29T10:00:00Z')), '2026-27');
  assert.equal(financialYear(new Date('2099-06-01T00:00:00Z')), '2099-00');
});
