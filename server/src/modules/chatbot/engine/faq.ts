/**
 * "Build from FAQ": rule-based parsing of pasted Q&A text or CSV into FAQ
 * entries, and turning reviewed entries into flows + phrase triggers.
 * No external AI — formats understood:
 *   1. Q:/A: lines (also "Question:" / "Answer:"), multi-line answers
 *   2. CSV / TSV / semicolon with a question and an answer column
 *      (optional header row; optional 3rd "keywords" column, separated by |)
 *   3. Blank-line separated blocks: first line = question, rest = answer
 *   4. A line ending in "?" followed by answer lines
 */
import type { BotDefinition, BotFlow, BotTrigger } from '../definition.schema.js';
import { normalize } from './match.js';

export interface FaqEntry { question: string; answer: string; keywords: string[] }
export interface FaqParseResult { format: 'qa' | 'csv' | 'blocks' | 'questions' | 'none'; entries: FaqEntry[]; skipped: string[] }

const MAX_ENTRIES = 200;
const STOP = new Set('a an and are as at be can do does for from how i in is it me my of on or our please the to we what when where which who why will with you your'.split(' '));

export const keywordsFor = (question: string): string[] =>
  [...new Set(normalize(question).split(' ').filter((t) => t.length > 2 && !STOP.has(t)))].slice(0, 4);

const entry = (q: string, a: string, kw?: string[]): FaqEntry | null => {
  const question = q.replace(/^\s*(q(uestion)?\s*[:.)-]|\d+[.)])\s*/i, '').trim().slice(0, 200);
  const answer = a.replace(/^\s*a(nswer)?\s*[:.)-]\s*/i, '').trim().slice(0, 2000);
  if (!question || !answer) return null;
  const keywords = (kw?.length ? kw.map((k) => k.trim()).filter(Boolean) : keywordsFor(question)).slice(0, 10);
  return { question, answer, keywords };
};

/** Minimal RFC-4180-ish CSV line splitter (quotes, escaped quotes). */
const splitCsv = (line: string, sep: string): string[] => {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
};

const detectSep = (lines: string[]): string | null => {
  for (const sep of ['\t', ';', ',']) {
    const counts = lines.slice(0, 10).map((l) => splitCsv(l, sep).length);
    if (counts.length && counts.every((c) => c >= 2) && counts.filter((c) => c === counts[0]).length >= Math.ceil(counts.length * 0.8)) return sep;
  }
  return null;
};

export const parseFaq = (raw: string): FaqParseResult => {
  const text = raw.replace(/\r\n?/g, '\n').slice(0, 200_000);
  const lines = text.split('\n');
  const nonEmpty = lines.filter((l) => l.trim());
  const skipped: string[] = [];
  const done = (format: FaqParseResult['format'], entries: (FaqEntry | null)[]) => ({
    format,
    entries: entries.filter((e): e is FaqEntry => !!e).slice(0, MAX_ENTRIES),
    skipped,
  });
  if (!nonEmpty.length) return { format: 'none', entries: [], skipped };

  // 1. Q:/A:
  if (nonEmpty.some((l) => /^\s*q(uestion)?\s*:/i.test(l)) && nonEmpty.some((l) => /^\s*a(nswer)?\s*:/i.test(l))) {
    const out: (FaqEntry | null)[] = [];
    let q: string | null = null, a: string[] = [];
    const flush = () => {
      if (q !== null) { const e = entry(q, a.join('\n')); if (e) out.push(e); else skipped.push(q); }
      q = null; a = [];
    };
    for (const l of lines) {
      if (/^\s*q(uestion)?\s*:/i.test(l)) { flush(); q = l; }
      else if (q !== null && (/^\s*a(nswer)?\s*:/i.test(l) || a.length)) a.push(l);
      else if (q !== null && l.trim()) q += ' ' + l.trim();
    }
    flush();
    return done('qa', out);
  }

  // 2. CSV / TSV
  const sep = detectSep(nonEmpty);
  if (sep) {
    let rows = nonEmpty.map((l) => splitCsv(l, sep));
    const header = rows[0]!.map((h) => h.toLowerCase());
    let qi = 0, ai = 1, ki = 2;
    if (header.some((h) => /question|^q$/.test(h)) || header.some((h) => /answer|^a$/.test(h))) {
      qi = Math.max(0, header.findIndex((h) => /question|^q$/.test(h)));
      ai = header.findIndex((h) => /answer|^a$/.test(h));
      if (ai < 0) ai = qi === 0 ? 1 : 0;
      ki = header.findIndex((h) => /keyword|tag/.test(h));
      rows = rows.slice(1);
    }
    return done('csv', rows.map((r) => {
      const e = entry(r[qi] ?? '', r[ai] ?? '', ki >= 0 && r[ki] ? r[ki]!.split('|') : undefined);
      if (!e) skipped.push(r.join(sep).slice(0, 80));
      return e;
    }));
  }

  // 3. Blank-line blocks
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  if (blocks.length > 1 && blocks.every((b) => b.includes('\n'))) {
    return done('blocks', blocks.map((b) => {
      const [first, ...rest] = b.split('\n');
      const e = entry(first ?? '', rest.join('\n'));
      if (!e) skipped.push((first ?? '').slice(0, 80));
      return e;
    }));
  }

  // 4. Question lines ending with "?"
  const out: (FaqEntry | null)[] = [];
  let q: string | null = null, a: string[] = [];
  for (const l of nonEmpty) {
    if (/\?\s*$/.test(l)) { if (q) { const e = entry(q, a.join('\n')); if (e) out.push(e); else skipped.push(q); } q = l; a = []; }
    else if (q) a.push(l);
    else skipped.push(l.slice(0, 80));
  }
  if (q) { const e = entry(q, a.join('\n')); if (e) out.push(e); else skipped.push(q); }
  return done(out.length ? 'questions' : 'none', out);
};

const slug = (s: string) => normalize(s).replace(/ /g, '_').slice(0, 24) || 'faq';

/** Adds one flow (single message) + one phrase trigger per entry. Ids never collide with existing ones. */
export const applyFaq = (def: BotDefinition, entries: FaqEntry[]): BotDefinition => {
  const flowIds = new Set(def.flows.map((f) => f.id));
  const trigIds = new Set(def.triggers.map((t) => t.id));
  const unique = (base: string, used: Set<string>) => {
    let id = base, n = 2;
    while (used.has(id)) id = `${base}_${n++}`;
    used.add(id);
    return id;
  };
  const flows: BotFlow[] = [];
  const triggers: BotTrigger[] = [];
  const baseY = def.flows.length * 40;
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    const fid = unique(`faq_${slug(e.question)}`, flowIds);
    flows.push({ id: fid, name: e.question.slice(0, 60), startNodeId: 'a1', nodes: [{ id: 'a1', type: 'message', position: { x: 0, y: baseY }, data: { text: e.answer.slice(0, 2000) } }] });
    const values = [...new Set([e.question.slice(0, 200), ...(e.keywords.length ? [e.keywords.join(' ')] : [])])].slice(0, 50);
    triggers.push({ id: unique(`t_${slug(e.question)}`, trigIds), type: 'phrases', values, flowId: fid, priority: 5, enabled: true });
  }
  return { ...def, flows: [...def.flows, ...flows].slice(0, 300), triggers: [...def.triggers, ...triggers].slice(0, 500) };
};
