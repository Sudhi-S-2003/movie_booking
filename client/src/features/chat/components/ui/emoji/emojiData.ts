/**
 * Emoji dataset + local preferences. The dataset (@emoji-mart/data, native
 * set v15) is loaded with a dynamic import so it ships as its own chunk and
 * is fetched only when the picker or shortcode autocomplete is first used.
 */

export interface EmojiEntry {
  id: string;          // shortcode, e.g. "grinning"
  name: string;
  keywords: string[];
  emoticons?: string[];
  skins: string[];     // native glyphs; [0] = default, [1..5] = skin tones
}

export interface EmojiCategory {
  id: string;
  label: string;
  emojis: EmojiEntry[];
}

export interface EmojiDataset {
  categories: EmojiCategory[];
  byId: Map<string, EmojiEntry>;
  byNative: Map<string, EmojiEntry>;
  all: EmojiEntry[];
}

const CATEGORY_LABELS: Record<string, string> = {
  people: 'Smileys & people',
  nature: 'Animals & nature',
  foods: 'Food & drink',
  activity: 'Activities',
  places: 'Travel & places',
  objects: 'Objects',
  symbols: 'Symbols',
  flags: 'Flags',
};

interface RawData {
  categories: Array<{ id: string; emojis: string[] }>;
  emojis: Record<string, { id: string; name: string; keywords?: string[]; emoticons?: string[]; skins: Array<{ native: string }> }>;
}

let cache: Promise<EmojiDataset> | null = null;

export const loadEmojiData = (): Promise<EmojiDataset> => {
  if (!cache) {
    cache = import('@emoji-mart/data/sets/15/native.json').then((mod) => {
      const raw = ((mod as { default?: unknown }).default ?? mod) as RawData;
      const byId = new Map<string, EmojiEntry>();
      const byNative = new Map<string, EmojiEntry>();
      for (const e of Object.values(raw.emojis)) {
        const entry: EmojiEntry = {
          id: e.id,
          name: e.name,
          keywords: e.keywords ?? [],
          ...(e.emoticons ? { emoticons: e.emoticons } : {}),
          skins: e.skins.map((s) => s.native),
        };
        byId.set(e.id, entry);
        entry.skins.forEach((n) => byNative.set(n, entry));
      }
      const categories = raw.categories.map((c) => ({
        id: c.id,
        label: CATEGORY_LABELS[c.id] ?? c.id,
        emojis: c.emojis.map((id) => byId.get(id)).filter((x): x is EmojiEntry => !!x),
      }));
      return { categories, byId, byNative, all: categories.flatMap((c) => c.emojis) };
    }).catch((err) => {
      cache = null;
      throw err;
    });
  }
  return cache;
};

/**
 * Ranked search over shortcode, name, keywords and emoticons. Prefix matches
 * on the shortcode rank highest, then word-prefix on name/keywords, then
 * substring. Multi-word queries require every word to match somewhere.
 */
export const searchEmoji = (data: EmojiDataset, query: string, limit = 120): EmojiEntry[] => {
  const q = query.trim().toLowerCase().replace(/^:|:$/g, '');
  if (!q) return [];
  const words = q.split(/[\s_]+/).filter(Boolean);
  const scored: Array<{ e: EmojiEntry; s: number }> = [];
  for (const e of data.all) {
    const id = e.id.toLowerCase();
    const name = e.name.toLowerCase();
    const hay = [id, name, ...e.keywords, ...(e.emoticons ?? [])].map((x) => x.toLowerCase());
    let score = 0;
    let ok = true;
    for (const w of words) {
      let best = 0;
      if (id === w) best = 100;
      else if (id.startsWith(w)) best = 80;
      else if (hay.some((h) => h.split(/[\s_-]+/).some((p) => p.startsWith(w)))) best = 50;
      else if (hay.some((h) => h.includes(w))) best = 20;
      if (!best) { ok = false; break; }
      score += best;
    }
    if (ok) scored.push({ e, s: score - id.length * 0.1 });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map((x) => x.e);
};

// ── Preferences (per browser; keyed so different users don't mix) ──────────

const FREQ_KEY = 'chat.emoji.frequent.v1';
const SKIN_KEY = 'chat.emoji.skin.v1';

interface FreqRow { id: string; count: number; last: number }

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
};

const userKey = (base: string, userId?: string) => (userId ? `${base}.${userId}` : base);

/** Records a pick; ranking = count weighted by recency (half-life ~ 7 days). */
export const recordEmojiUse = (id: string, userId?: string) => {
  const key = userKey(FREQ_KEY, userId);
  const rows = readJson<FreqRow[]>(key, []);
  const now = Date.now();
  const row = rows.find((r) => r.id === id);
  if (row) { row.count += 1; row.last = now; } else rows.push({ id, count: 1, last: now });
  writeJson(key, rows.sort((a, b) => b.last - a.last).slice(0, 60));
};

export const getFrequentEmoji = (userId?: string, limit = 24): string[] => {
  const now = Date.now();
  const HALF_LIFE = 7 * 24 * 3600 * 1000;
  return readJson<FreqRow[]>(userKey(FREQ_KEY, userId), [])
    .map((r) => ({ id: r.id, s: r.count * Math.pow(0.5, (now - r.last) / HALF_LIFE) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((r) => r.id);
};

export const DEFAULT_FREQUENT = ['+1', 'heart', 'joy', 'pray', 'fire', 'tada', 'slightly_smiling_face', 'thinking_face'];

export const getSkinTone = (): number => {
  const n = readJson<number>(SKIN_KEY, 0);
  return n >= 0 && n <= 5 ? n : 0;
};
export const setSkinTone = (n: number) => writeJson(SKIN_KEY, n);

export const nativeFor = (e: EmojiEntry, tone: number): string => e.skins[tone] ?? e.skins[0] ?? '';

/** Emoticon → emoji conversions applied in the composer when followed by a space. */
export const EMOTICONS: Record<string, string> = {
  ':)': '🙂', ':-)': '🙂', ':(': '🙁', ':-(': '🙁', ':D': '😃', ':-D': '😃', ';)': '😉', ';-)': '😉',
  ':P': '😛', ':-P': '😛', ':p': '😛', ':O': '😮', ':o': '😮', ":'(": '😢', '<3': '❤️', '</3': '💔', ':|': '😐', 'xD': '😆', 'XD': '😆',
};
