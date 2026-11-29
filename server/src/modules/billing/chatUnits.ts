/**
 * Chat message size → billable units. No imports on purpose: models,
 * validators and billing all use it without pulling each other in.
 *
 * Easy to explain on a price list: a message's size band decides its units;
 * the conversation decides the price per unit (catalog chat price tiers).
 *
 *   up to     100 chars →  1      up to   5,000 →  7      up to  25,000 → 15
 *   up to     250       →  2      up to  10,000 →  9      up to  30,000 → 20
 *   up to     500       →  3      up to  20,000 → 10      up to 1,00,000 → 35
 *   up to   1,000       →  4
 *   up to   2,000       →  5
 *
 * Above 1 lakh: 35 + 5 units per extra lakh (or part of one), so huge messages
 * pay for the storage and delivery they cause: 2 lakh → 40, 10 lakh → 80,
 * 1 crore (the maximum, CHAT_MAX_CHARS) → 530.
 */
export const CHAT_MAX_CHARS = 10_000_000;

export const CHAT_UNIT_BANDS: ReadonlyArray<readonly [maxChars: number, units: number]> = [
  [100, 1], [250, 2], [500, 3], [1_000, 4], [2_000, 5], [5_000, 7],
  [10_000, 9], [20_000, 10], [25_000, 15], [30_000, 20], [100_000, 35],
];
/** Past the last band: this many units per extra block of CHAT_EXTRA_BLOCK characters. */
export const CHAT_EXTRA_BLOCK = 100_000;
export const CHAT_EXTRA_UNITS_PER_BLOCK = 5;

export const chatUnitsForLength = (length: number): number => {
  const n = Number.isFinite(length) && length > 0 ? Math.floor(length) : 0;
  for (const [max, units] of CHAT_UNIT_BANDS) if (n <= max) return units;
  const [lastMax, lastUnits] = CHAT_UNIT_BANDS[CHAT_UNIT_BANDS.length - 1]!;
  return lastUnits + CHAT_EXTRA_UNITS_PER_BLOCK * Math.ceil((n - lastMax) / CHAT_EXTRA_BLOCK);
};

export const chatUnitsForText = (text: string): number => chatUnitsForLength(typeof text === 'string' ? text.length : 0);

/** Units per non-text message type (approved price list). Any multiple of 0.125 is allowed. */
export const CHAT_TYPE_UNITS = {
  emoji: 0.5,
  card: 1.25,   // contact, location, date, event
  image: 2,     // per image
  file: 3,      // per file
} as const;

/**
 * Units for one chat message:
 *   text            size bands on its length
 *   emoji / sticker 0.5
 *   contact, location, date, event card   1.25
 *   image           2 per image (+ caption by size bands)
 *   file            3 per file  (+ caption by size bands)
 * Attachments on a plain text message are charged like files.
 */
export const chatUnitsForMessage = (msg: { contentType?: string; text?: string; emoji?: string; attachments?: readonly unknown[] }): number => {
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  const caption = text ? chatUnitsForLength(text.length) : 0;
  const count = Array.isArray(msg.attachments) ? msg.attachments.length : 0;
  switch (msg.contentType) {
    case 'emoji':
      return CHAT_TYPE_UNITS.emoji;
    case 'contact':
    case 'location':
    case 'date':
    case 'event':
      return CHAT_TYPE_UNITS.card;
    case 'image':
      return CHAT_TYPE_UNITS.image * Math.max(1, count) + caption;
    case 'file':
      return CHAT_TYPE_UNITS.file * Math.max(1, count) + caption;
    default: // text (and anything else text-like)
      return chatUnitsForLength(text.length) + CHAT_TYPE_UNITS.file * count;
  }
};
