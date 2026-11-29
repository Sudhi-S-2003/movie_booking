import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_MAX_CHARS, chatUnitsForLength, chatUnitsForMessage } from '../src/modules/billing/chatUnits.js';
import { chatPriceTier } from '../src/modules/chat/services/chatPricing.js';
import { SERVICE_REGISTRY, SERVICE_KEYS, CHAT_TIERS } from '../src/modules/catalog/catalog.registry.js';

test('chat units follow the size bands, edges included', () => {
  const cases: Array<[chars: number, units: number]> = [
    [0, 1], [1, 1], [100, 1], [101, 2], [250, 2], [251, 3], [500, 3], [501, 4],
    [1_000, 4], [1_001, 5], [2_000, 5], [2_001, 7], [5_000, 7], [5_001, 9],
    [10_000, 9], [10_001, 10], [20_000, 10], [20_001, 15], [25_000, 15],
    [25_001, 20], [30_000, 20], [30_001, 35], [31_000, 35], [100_000, 35],
    [100_001, 40], [200_000, 40], [200_001, 45], [300_000, 45], [300_001, 50], [500_000, 55],
    [500_001, 60], [1_000_000, 80], [1_000_001, 85], [2_000_000, 130], [2_000_001, 135], [3_000_000, 180],
    [5_000_000, 280], [7_500_000, 405], [CHAT_MAX_CHARS, 530],
  ];
  for (const [chars, units] of cases) assert.equal(chatUnitsForLength(chars), units, `${chars} chars`);
  assert.equal(CHAT_MAX_CHARS, 10_000_000);
});

test('chat price tier follows the conversation kind and group size', () => {
  assert.equal(chatPriceTier('direct'), CHAT_TIERS.DIRECT);
  assert.equal(chatPriceTier('bot'), CHAT_TIERS.DIRECT);
  assert.equal(chatPriceTier('api'), CHAT_TIERS.GUEST);
  assert.equal(chatPriceTier('group', 4), CHAT_TIERS.GROUP_LT5);
  assert.equal(chatPriceTier('group', 5), CHAT_TIERS.GROUP_LT25);
  assert.equal(chatPriceTier('group', 24), CHAT_TIERS.GROUP_LT25);
  assert.equal(chatPriceTier('group', 25), CHAT_TIERS.GROUP_LT100);
  assert.equal(chatPriceTier('group', 99), CHAT_TIERS.GROUP_LT100);
  assert.equal(chatPriceTier('group', 100), CHAT_TIERS.GROUP_LT500);
  assert.equal(chatPriceTier('group', 499), CHAT_TIERS.GROUP_LT500);
  assert.equal(chatPriceTier('group', 500), CHAT_TIERS.GROUP_500);
});

test('chat base prices match the agreed price list (micros per unit)', () => {
  const chat = SERVICE_REGISTRY.find((s) => s.key === SERVICE_KEYS.CHAT)!;
  const price = (k: string) => chat.defaultPriceTiers!.find((t) => t.key === k)!.basePrice;
  assert.equal(chat.defaultBasePrice, 7_560);           // ₹0.00756
  assert.equal(price(CHAT_TIERS.DIRECT), 7_560);        // ₹0.00756
  assert.equal(price(CHAT_TIERS.GUEST), 4_560);         // ₹0.00456
  assert.equal(price(CHAT_TIERS.GROUP_LT5), 17_560);    // ₹0.01756
  assert.equal(price(CHAT_TIERS.GROUP_LT25), 27_560);   // ₹0.02756
  assert.equal(price(CHAT_TIERS.GROUP_LT100), 37_560);  // ₹0.03756
  assert.equal(price(CHAT_TIERS.GROUP_LT500), 47_560);  // ₹0.04756
  assert.equal(price(CHAT_TIERS.GROUP_500), 57_570);    // ₹0.05757
});

test('chat units by message type (approved list)', () => {
  assert.equal(chatUnitsForMessage({ contentType: 'text', text: 'hello' }), 1);
  assert.equal(chatUnitsForMessage({ contentType: 'text', text: 'x'.repeat(101) }), 2);
  assert.equal(chatUnitsForMessage({ contentType: 'emoji', emoji: '🎉' }), 0.5);
  for (const t of ['contact', 'location', 'date', 'event']) assert.equal(chatUnitsForMessage({ contentType: t }), 1.25, t);
  assert.equal(chatUnitsForMessage({ contentType: 'image', attachments: ['a'] }), 2);
  assert.equal(chatUnitsForMessage({ contentType: 'image', attachments: ['a', 'b', 'c'] }), 6);
  assert.equal(chatUnitsForMessage({ contentType: 'image', attachments: ['a'], text: 'nice view' }), 3); // 2 + caption 1
  assert.equal(chatUnitsForMessage({ contentType: 'file', attachments: ['f'] }), 3);
  assert.equal(chatUnitsForMessage({ contentType: 'file', attachments: ['f', 'g'] }), 6);
});

test('group tier month key uses the Indian calendar month', async () => {
  const { istMonth } = await import('../src/modules/chat/services/chatPricing.js');
  assert.equal(istMonth(new Date('2026-11-30T18:29:00Z')), '2026-11'); // 30 Nov 23:59 IST
  assert.equal(istMonth(new Date('2026-11-30T18:31:00Z')), '2026-12'); // 1 Dec 00:01 IST
});
