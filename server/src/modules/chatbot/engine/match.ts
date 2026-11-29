/**
 * Trigger matching: keyword (exact / contains / startsWith, case-insensitive),
 * safe pattern (utils/safeRegex) and phrase lists with deterministic fuzzy
 * matching. Pure functions — shared by the runtime, test-run and validator.
 */
import { safeRegexTest } from '../../../utils/safeRegex.util.js';
import type { BotTrigger } from '../definition.schema.js';

const MAX_INPUT = 500;

export const normalize = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_INPUT);

const tokens = (s: string): string[] => normalize(s).split(' ').filter(Boolean);

/** Levenshtein distance with an early exit once `max` is exceeded. */
export const editDistance = (a: string, b: string, max = 3): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] ?? max + 1;
};

const tokenTolerance = (t: string) => (t.length >= 8 ? 2 : t.length >= 4 ? 1 : 0);

/**
 * A phrase matches when every phrase token appears in the input within a
 * small edit distance (typos), ignoring very short stop-ish tokens.
 */
export const phraseMatches = (phrase: string, input: string): boolean => {
  const want = tokens(phrase).filter((t) => t.length > 2 || /\d/.test(t));
  const have = tokens(input);
  if (!want.length || !have.length) return false;
  return want.every((w) => have.some((h) => h === w || editDistance(h, w, tokenTolerance(w)) <= tokenTolerance(w)));
};

export const keywordMatches = (keyword: string, mode: BotTrigger['match'], input: string): boolean => {
  const k = normalize(keyword);
  const t = normalize(input);
  if (!k) return false;
  if (mode === 'exact') return t === k;
  if (mode === 'startsWith') return t.startsWith(k);
  return ` ${t} `.includes(` ${k} `) || (k.includes(' ') && t.includes(k));
};

export const triggerMatches = (trigger: BotTrigger, input: string): boolean => {
  if (!trigger.enabled) return false;
  switch (trigger.type) {
    case 'keyword':
      return trigger.values.some((v) => keywordMatches(v, trigger.match ?? 'contains', input));
    case 'pattern':
      return trigger.values.some((v) => safeRegexTest(v, input.slice(0, MAX_INPUT), 'i'));
    case 'phrases':
      return trigger.values.some((v) => phraseMatches(v, input));
  }
};

const TYPE_RANK: Record<BotTrigger['type'], number> = { keyword: 0, pattern: 1, phrases: 2 };

/** Ordered by priority (desc), then precision (keyword > pattern > phrases), then authoring order. */
export const orderTriggers = (triggers: readonly BotTrigger[]): BotTrigger[] =>
  triggers
    .map((t, i) => ({ t, i }))
    .sort((a, b) => b.t.priority - a.t.priority || TYPE_RANK[a.t.type] - TYPE_RANK[b.t.type] || a.i - b.i)
    .map((x) => x.t);

export const findTrigger = (triggers: readonly BotTrigger[], input: string): BotTrigger | null =>
  orderTriggers(triggers).find((t) => triggerMatches(t, input)) ?? null;

// ── Compiled trigger index (hot path) ────────────────────────────────────────
//
// Built once per published version (definitions are immutable and cached),
// memoised on the triggers array identity. Per message:
//   exact keywords      → one Map lookup
//   contains keywords   → token index (whole-word semantics)
//   startsWith / pattern→ small always-checked list (patterns capped at MAX_PATTERNS)
//   phrases (fuzzy)     → token index + a symmetric-delete index (edit distance ≤ 1
//                         per token via O(token length) lookups; ≤ 2 for long tokens)
// Candidates are verified against pre-normalised values with the same semantics
// as `triggerMatches`; the best `orderTriggers` rank wins (== `findTrigger`).

export const MAX_PATTERNS = 50;

interface CTrigger { t: BotTrigger; rank: number; norm: string[]; want: string[][] }
interface CompiledTriggers {
  all: CTrigger[];
  exact: Map<string, CTrigger[]>;
  byToken: Map<string, CTrigger[]>;
  deletes: Map<string, string[]>; // 1-deletion variant → vocabulary tokens
  always: CTrigger[];
}

const compiledCache = new WeakMap<readonly BotTrigger[], CompiledTriggers>();

const push = <V>(m: Map<string, V[]>, k: string, v: V) => {
  const arr = m.get(k);
  if (!arr) m.set(k, [v]);
  else if (!arr.includes(v)) arr.push(v);
};
const deletions = (w: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) out.push(w.slice(0, i) + w.slice(i + 1));
  return out;
};
const significant = (tokensOf: string) => tokensOf.split(' ').filter((t) => t.length > 2 || /\d/.test(t));

export const compileTriggers = (triggers: readonly BotTrigger[]): CompiledTriggers => {
  const hit = compiledCache.get(triggers);
  if (hit) return hit;
  const ordered = orderTriggers(triggers.filter((t) => t.enabled));
  const c: CompiledTriggers = { all: [], exact: new Map(), byToken: new Map(), deletes: new Map(), always: [] };
  let patterns = 0;
  ordered.forEach((t, rank) => {
    const norm = t.type === 'pattern' ? t.values : t.values.map(normalize).filter(Boolean);
    const ct: CTrigger = { t, rank, norm, want: t.type === 'phrases' ? norm.map(significant) : [] };
    c.all.push(ct);
    if (t.type === 'pattern') { if (patterns++ < MAX_PATTERNS) c.always.push(ct); return; }
    if (t.type === 'keyword' && t.match === 'startsWith') { c.always.push(ct); return; }
    for (const n of norm) {
      if (t.type === 'keyword' && t.match === 'exact') push(c.exact, n, ct);
      else for (const tok of n.split(' ')) push(c.byToken, tok, ct);
    }
  });
  for (const tok of c.byToken.keys()) if (tok.length >= 4) for (const d of deletions(tok)) push(c.deletes, d, tok);
  compiledCache.set(triggers, c);
  return c;
};

const verify = (ct: CTrigger, n: string, have: string[], raw: string): boolean => {
  const { t } = ct;
  switch (t.type) {
    case 'pattern':
      return t.values.some((v) => safeRegexTest(v, raw.slice(0, MAX_INPUT), 'i'));
    case 'keyword': {
      const mode = t.match ?? 'contains';
      return ct.norm.some((k) => (mode === 'exact' ? n === k : mode === 'startsWith' ? n.startsWith(k) : ` ${n} `.includes(` ${k} `)));
    }
    case 'phrases':
      return ct.want.some((want) => want.length > 0 && want.every((w) => have.some((h) => h === w || editDistance(h, w, tokenTolerance(w)) <= tokenTolerance(w))));
  }
};

/** Tokens in the vocabulary within edit distance ~1 of `tok` (via the delete index). */
const fuzzyNeighbours = (c: CompiledTriggers, tok: string): string[] => {
  if (tok.length < 4) return [];
  const out = new Set<string>(c.deletes.get(tok) ?? []); // vocab word = tok + 1 char
  for (const d of deletions(tok)) {
    if (c.byToken.has(d)) out.add(d); // vocab word = tok - 1 char
    for (const w of c.deletes.get(d) ?? []) out.add(w); // substitution / transposition-ish
  }
  return [...out];
};

/** Indexed equivalent of `findTrigger`. */
export const matchTrigger = (triggers: readonly BotTrigger[], input: string): BotTrigger | null => {
  const c = compileTriggers(triggers);
  const n = normalize(input);
  if (!n) return null;
  const have = n.split(' ');
  const cands = new Set<CTrigger>(c.exact.get(n) ?? []);
  for (const tok of new Set(have.slice(0, 60))) {
    for (const ct of c.byToken.get(tok) ?? []) cands.add(ct);
    for (const v of fuzzyNeighbours(c, tok)) for (const ct of c.byToken.get(v) ?? []) if (ct.t.type === 'phrases') cands.add(ct);
  }
  for (const ct of c.always) cands.add(ct);
  let best: CTrigger | null = null;
  for (const ct of [...cands].sort((a, b) => a.rank - b.rank)) {
    if (verify(ct, n, have, input)) { best = ct; break; }
  }
  return best?.t ?? null;
};

/** Up to `limit` triggers sharing (fuzzy) significant tokens with the input — for "Did you mean…". */
export const suggestTriggers = (triggers: readonly BotTrigger[], input: string, limit = 3): BotTrigger[] => {
  const c = compileTriggers(triggers);
  const toks = significant(normalize(input)).filter((t) => t.length > 2);
  const score = new Map<CTrigger, number>();
  for (const tok of new Set(toks.slice(0, 30))) {
    const near = new Set([tok, ...fuzzyNeighbours(c, tok)]);
    for (const v of near) for (const ct of c.byToken.get(v) ?? []) score.set(ct, (score.get(ct) ?? 0) + 1);
    for (const ct of c.exact.get(tok) ?? []) score.set(ct, (score.get(ct) ?? 0) + 1);
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1] || a[0].rank - b[0].rank).slice(0, limit).map(([ct]) => ct.t);
};
