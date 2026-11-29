/**
 * Chatbot v2 runtime engine — a deterministic state machine.
 *
 *   runTurn(definition, state, input, ctx) → { outputs, state, outcome, trace }
 *
 * No database access: the only side effects (HTTP for api nodes) are injected
 * through `ctx.fetchJson`, so the live runtime and the test-run endpoint
 * execute exactly the same code. Each turn executes at most MAX_STEPS nodes;
 * a graph that loops without asking for input is cut off (`step_limit`).
 */
import type { BotDefinition, BotFlow, BotNode, NodeOf } from '../definition.schema.js';
import { matchTrigger, normalize, suggestTriggers } from './match.js';
import { render, type Vars } from './template.js';

export const MAX_STEPS = 25;

export interface RunState {
  flowId: string | null;
  nodeId: string | null;
  /** The current node is a question/buttons node waiting for the user's reply. */
  awaiting: boolean;
  retries: number;
  vars: Vars;
  /** Consecutive "didn't understand" replies (escalation to a person). */
  misses?: number | undefined;
  /** Which fallback wording was used last (wording alternates). */
  lastFallback?: number | undefined;
}

export interface OutputButton { id: string; label: string; url?: string }
export interface BotOutput {
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'file';
  buttons?: OutputButton[];
  delayMs?: number;
  /** This message waits for an answer (buttons / question). */
  prompt?: { nodeId: string; kind: "buttons" | "question"; variable?: string; inputType?: string };
  /** "Did you mean…" suggestions — tapping sends the label. */
  suggestions?: string[];
  handoff?: "ticket" | "member";
}

export type Outcome = 'awaiting' | 'completed' | 'handoff' | 'fallback' | 'step_limit' | 'idle';

export interface HandoffRequest { target: 'ticket' | 'member'; message: string }

export interface TurnResult {
  outputs: BotOutput[];
  state: RunState;
  outcome: Outcome;
  /** Nodes executed this turn, in order. */
  trace: { flowId: string; nodeId: string }[];
  triggerId?: string;
  /** Set when this turn started a new run (trigger, welcome or fallback flow). */
  startedFlowId?: string;
  /** No trigger matched the input (logged for "add an answer" insights). */
  unmatched?: boolean;
  handoff?: HandoffRequest;
}

export interface ApiRequest { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: string; timeoutMs: number }

export interface TurnContext {
  /** No earlier bot run exists for this conversation (welcome flow eligibility). */
  firstContact: boolean;
  /** Read-only system variables (user.name, conversation.id, …). */
  system: Vars;
  /** Inside business hours (or business hours disabled). */
  inHours: boolean;
  secrets?: Record<string, string>;
  fetchJson?: (req: ApiRequest) => Promise<unknown>;
  /** false = no active session: unmatched input gets no reply (only triggers, built-ins or the welcome start one). */
  inSession?: boolean;
  /** Group chats where the bot was not mentioned: only triggers and answers to its own prompts. */
  quiet?: boolean;
}

export const freshState = (def: BotDefinition): RunState => ({
  flowId: null,
  nodeId: null,
  awaiting: false,
  retries: 0,
  vars: Object.fromEntries(def.variables.filter((v) => v.default !== undefined).map((v) => [v.key, v.default ?? ''])),
});

// ── Input validation for question nodes ──────────────────────────────────────

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

const pad = (n: number) => String(n).padStart(2, '0');

const parseDate = (raw: string): string | null => {
  const s = raw.trim();
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  let y: number, m: number, d: number;
  if (ymd) [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};

/** Returns the normalised value, or null when the input is invalid. */
export const validateAnswer = (node: NodeOf<'question'>['data'], raw: string): string | null => {
  const s = raw.trim().slice(0, 1000);
  if (!s) return null;
  switch (node.validation) {
    case 'text':
      return s;
    case 'number': {
      const n = s.replace(/,/g, '');
      return /^-?\d+(\.\d+)?$/.test(n) ? String(Number(n)) : null;
    }
    case 'email':
      return EMAIL.test(s) ? s.toLowerCase() : null;
    case 'phone': {
      if (!/^\+?[\d\s().-]{7,22}$/.test(s)) return null;
      const digits = s.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15 ? (s.startsWith('+') ? '+' : '') + digits : null;
    }
    case 'date':
      return parseDate(s);
    case 'choice': {
      const choices = node.choices ?? [];
      const idx = /^\d+$/.test(s) ? Number(s) - 1 : -1;
      if (idx >= 0 && idx < choices.length) return choices[idx] ?? null;
      return choices.find((c) => normalize(c) === normalize(s)) ?? null;
    }
  }
};

// ── Conditions ───────────────────────────────────────────────────────────────

const evalRule = (op: NodeOf<'condition'>['data']['rules'][number]['op'], actual: string | undefined, expected: string): boolean => {
  const a = (actual ?? '').trim();
  switch (op) {
    case 'exists': return a !== '';
    case 'not_exists': return a === '';
    case 'eq': return normalize(a) === normalize(expected);
    case 'neq': return normalize(a) !== normalize(expected);
    case 'contains': return normalize(a).includes(normalize(expected));
    case 'gt':
    case 'lt': {
      const x = Number(a), y = Number(expected);
      if (!Number.isFinite(x) || !Number.isFinite(y) || a === '') return false;
      return op === 'gt' ? x > y : x < y;
    }
  }
};

/** Read `a.b[0].c` from a JSON value. */
export const readPath = (value: unknown, path: string): unknown => {
  let cur: unknown = value;
  for (const part of path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
};

const stringify = (v: unknown): string =>
  v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v).slice(0, 500) : String(v).slice(0, 500);

// ── Engine ───────────────────────────────────────────────────────────────────

export const findFlow = (def: BotDefinition, flowId: string | null | undefined): BotFlow | undefined =>
  flowId ? def.flows.find((f) => f.id === flowId) : undefined;

const findNode = (flow: BotFlow | undefined, nodeId: string | null | undefined): BotNode | undefined =>
  flow && nodeId ? flow.nodes.find((n) => n.id === nodeId) : undefined;

interface Cursor { flowId: string; nodeId: string }

const startOf = (def: BotDefinition, flowId: string | undefined): Cursor | null => {
  const flow = findFlow(def, flowId);
  return flow && flow.startNodeId ? { flowId: flow.id, nodeId: flow.startNodeId } : null;
};

export const runTurn = async (
  def: BotDefinition,
  prev: RunState | null,
  input: string,
  ctx: TurnContext,
): Promise<TurnResult> => {
  const state: RunState = prev ? { ...prev, vars: { ...prev.vars } } : freshState(def);
  const outputs: BotOutput[] = [];
  const trace: TurnResult['trace'] = [];
  const result: Omit<TurnResult, 'outputs' | 'state' | 'outcome' | 'trace'> = {};
  const scope = (): Vars => ({ ...ctx.system, ...state.vars });
  const say = (o: BotOutput) => {
    if (o.text.trim() || o.mediaUrl || o.buttons?.length) outputs.push(o);
  };
  const finish = (outcome: Outcome): TurnResult => {
    if (outcome !== 'awaiting') Object.assign(state, { flowId: null, nodeId: null, awaiting: false, retries: 0 });
    return { outputs, state, outcome, trace, ...result };
  };

  /** Return keeping the waiting state (menu / escalation prompts). */
  const hold = (outcome: Outcome): TurnResult => ({ outputs, state, outcome, trace, ...result });
  const menu = menuSpec(def);
  const builtins = def.settings.builtins?.enabled !== false;
  const canHandoff = def.settings.fallback.mode !== 'none';

  const handoffNow = (message?: string): TurnResult => {
    result.handoff = { target: def.settings.handoff.target, message: handoffText(def, ctx, message || def.settings.handoff.message) };
    say({ text: render(result.handoff.message, scope()), handoff: result.handoff.target });
    state.misses = 0;
    return finish('handoff');
  };
  /** Show the main menu as a new interactive prompt (previous prompts expire). */
  const showMenu = (prompt?: string): boolean => {
    if (!menu) return false;
    say({ text: render(prompt ?? menu.prompt, scope()), buttons: menu.buttons, prompt: { nodeId: MENU, kind: 'buttons' } });
    Object.assign(state, { flowId: MENU, nodeId: MENU, awaiting: true, retries: 0 });
    return true;
  };
  /** The run finished: completed, optionally followed by "Anything else?" (state then waits on it). */
  const done = (allowMenu = true): TurnResult =>
    allowMenu && menu?.afterAnswer && outputs.length > 0 && showMenu() ? hold('completed') : finish('completed');
  const startMenu = (): Cursor | null => {
    const c = menu ? startOf(def, menu.flowId) : startOf(def, def.settings.welcomeFlowId);
    if (c) { result.triggerId = 'menu'; result.startedFlowId = c.flowId; }
    return c;
  };
  const markStarted = (c: Cursor | null, triggerId: string): Cursor | null => {
    if (c) { result.triggerId = triggerId; result.startedFlowId = c.flowId; state.misses = 0; }
    return c;
  };

  /** Never a dead end: options, "Did you mean…", escalation to a person. */
  const fallback = (): TurnResult | Cursor => {
    result.unmatched = true;
    result.triggerId ??= 'fallback';
    const fb = def.settings.fallback;
    if (fb.mode === 'handoff') return handoffNow();
    if (fb.mode === 'flow') { const c = startOf(def, fb.flowId); if (c) { result.startedFlowId = c.flowId; return c; } }
    if (fb.mode === 'none') return finish('fallback');
    state.misses = (state.misses ?? 0) + 1;
    if (state.misses >= 3 && canHandoff) return handoffNow("I'm still having trouble understanding — let me connect you with the team.");
    if (state.misses === 2 && canHandoff) {
      say({
        text: "I'm having trouble understanding — want me to connect you with the team?",
        buttons: [{ id: ESC_YES, label: 'Yes, connect me' }, { id: ESC_NO, label: 'No, show options' }],
        prompt: { nodeId: ESCALATE, kind: 'buttons' },
      });
      Object.assign(state, { flowId: ESCALATE, nodeId: ESCALATE, awaiting: true, retries: 0 });
      return hold('fallback');
    }
    // Alternate wording so the same text never appears twice in a row.
    const base = state.lastFallback === 0 ? FALLBACK_ALT : render(fb.message || FALLBACK_ALT, scope());
    state.lastFallback = state.lastFallback === 0 ? 1 : 0;
    const sugg = suggestTriggers(def.triggers, input, 3).map((s) => s.values[0] ?? '').filter(Boolean);
    if (sugg.length) {
      const quoted = sugg.map((s) => `"${s}"`);
      const last = quoted.pop();
      say({
        text: `${base}\n\nDid you mean ${quoted.length ? `${quoted.join(', ')} or ${last}` : last}?`,
        suggestions: [...sugg, ...(canHandoff ? ['Talk to a person'] : [])],
      });
      return finish('fallback');
    }
    if (showMenu(base)) return hold('fallback');
    say({ text: base, ...(canHandoff ? { suggestions: ['Talk to a person'] } : {}) });
    return finish('fallback');
  };

  let cursor: Cursor | null = null;
  let consumed = false;
  const said = normalize(input);

  // 0a. Built-in commands — available in every bot, before anything else.
  if (builtins && said && !ctx.quiet) {
    if (AGENT_WORDS.has(said) && canHandoff) return handoffNow();
    if (RESTART_WORDS.has(said)) {
      Object.assign(state, freshState(def));
      const c = markStarted(startOf(def, def.settings.welcomeFlowId), 'restart');
      if (c) { cursor = c; consumed = true; }
      else if (showMenu("Let's start over. Here's what I can help with:")) return hold('completed');
    } else if (HELP_WORDS.has(said)) {
      state.misses = 0;
      if (!state.awaiting && showMenu("Here's what I can help with:")) { result.triggerId = 'menu'; result.startedFlowId = MENU; return hold('completed'); }
      // No menu (or mid-question): list what the bot understands and keep any pending question.
      const topics = def.triggers.filter((t) => t.enabled && t.type !== 'pattern').map((t) => t.values[0] ?? '').filter(Boolean).slice(0, 4);
      say({
        text: state.awaiting ? "No problem — you can answer the question above, or pick one of these:" : "Here's what I can help with:",
        suggestions: [...topics, ...(menu ? ['Main menu'] : []), ...(canHandoff ? ['Talk to a person'] : []), 'Restart'],
      });
      return state.awaiting ? hold('awaiting') : finish('completed');
    }
  }

  // 0b. Menu / escalation prompts.
  if (!consumed && state.awaiting && (state.flowId === MENU || state.flowId === ESCALATE)) {
    const kind = state.flowId;
    Object.assign(state, { flowId: null, nodeId: null, awaiting: false, retries: 0 });
    if (kind === ESCALATE) {
      const pick = pickButton([{ id: ESC_YES, label: 'Yes, connect me' }, { id: ESC_NO, label: 'No, show options' }], input)
        ?? (/^(y|yes|yeah|ok|sure)$/.test(said) ? { id: ESC_YES, label: '' } : /^(n|no|nope)$/.test(said) ? { id: ESC_NO, label: '' } : undefined);
      if (pick?.id === ESC_YES) return handoffNow();
      if (pick?.id === ESC_NO) {
        state.misses = 0;
        if (showMenu("Sure — here's what I can help with:")) return hold('completed');
        say({ text: 'No problem — ask me anything.' });
        return finish('completed');
      }
    } else {
      const pick = menu ? pickButton(menu.buttons, input) : undefined;
      if (menu && pick) {
        consumed = true;
        result.triggerId = 'menu';
        state.misses = 0;
        if (pick.id === MENU_AGENT && canHandoff) return handoffNow();
        if (pick.id === MENU_DONE) { say({ text: render(menu.goodbye, scope()) }); return finish('completed'); }
        const target = menu.targets.get(pick.id);
        if (target) { cursor = { flowId: menu.flowId, nodeId: target }; result.startedFlowId = menu.flowId; }
      }
    }
  }

  // 1. A waiting question/buttons node consumes the input first.
  if (!consumed && state.awaiting) {
    const flow = findFlow(def, state.flowId);
    const node = findNode(flow, state.nodeId);
    if (!flow || !node || (node.type !== 'question' && node.type !== 'buttons')) {
      Object.assign(state, { flowId: null, nodeId: null, awaiting: false, retries: 0 });
    } else if (node.type === 'question') {
      const max = node.data.retries;
      const offered = state.retries < 0; // retries exhausted, recovery options shown
      const recovery = offered ? pickButton(QFAIL_BUTTONS, input) : undefined;
      const value = recovery ? null : validateAnswer(node.data, input);
      consumed = true;
      if (recovery?.id === QF_SKIP) {
        Object.assign(state, { awaiting: false, retries: 0 });
        if (!node.data.next) return done();
        cursor = { flowId: flow.id, nodeId: node.data.next };
      } else if (recovery?.id === QF_MENU) {
        Object.assign(state, { flowId: null, nodeId: null, awaiting: false, retries: 0 });
        if (showMenu("Sure — here's what I can help with:")) return hold('completed');
        consumed = false;
      } else if (recovery?.id === QF_AGENT) {
        return handoffNow();
      } else if (value !== null) {
        if (node.data.variable) state.vars[node.data.variable] = value;
        Object.assign(state, { awaiting: false, retries: 0, misses: 0 });
        if (!node.data.next) return done();
        cursor = { flowId: flow.id, nodeId: node.data.next };
      } else if (!offered && state.retries < max) {
        state.retries += 1;
        const left = max - state.retries + 1;
        say({
          text: `${render(node.data.errorText || 'That doesn’t look right — please try again.', scope())}${left > 0 ? ` (${left} ${left === 1 ? 'try' : 'tries'} left)` : ''}`,
          prompt: { nodeId: node.id, kind: 'question', variable: node.data.variable, inputType: node.data.validation },
        });
        return finish('awaiting');
      } else if (node.data.onFail) {
        Object.assign(state, { awaiting: false, retries: 0 });
        cursor = { flowId: flow.id, nodeId: node.data.onFail };
      } else if (!offered) {
        // Out of tries: never a dead end — offer to skip, see the menu or talk to a person.
        say({
          text: "That still doesn't look right. What would you like to do?",
          buttons: QFAIL_BUTTONS.filter((b) => (b.id !== QF_MENU || !!menu) && (b.id !== QF_AGENT || canHandoff)),
          prompt: { nodeId: node.id, kind: 'buttons' },
        });
        state.retries = -1;
        return finish('awaiting');
      } else {
        Object.assign(state, { flowId: null, nodeId: null, awaiting: false, retries: 0 });
        consumed = false; // fall through to triggers / fallback
      }
    } else {
      const s = input.trim();
      const idx = /^\d+$/.test(s) ? Number(s) - 1 : -1;
      const btn = node.data.buttons[idx] ?? node.data.buttons.find((b) => normalize(b.label) === normalize(s));
      const backToMenu = !!menu && flow.id !== menu.flowId && !btn && (idx === node.data.buttons.length || said === normalize(BACK_LABEL));
      if (backToMenu) {
        consumed = true;
        state.awaiting = false;
        cursor = startMenu();
      } else if (btn) {
        consumed = true;
        Object.assign(state, { awaiting: false, misses: 0 });
        if (node.data.saveAs) state.vars[node.data.saveAs] = btn.label;
        if (btn.url) say({ text: btn.url });
        if (!btn.next) return done();
        cursor = { flowId: flow.id, nodeId: btn.next };
      } else if (node.data.next) {
        consumed = true;
        state.awaiting = false;
        cursor = { flowId: flow.id, nodeId: node.data.next };
      } else {
        // Not one of the choices: a trigger may take over; otherwise re-show the choices (counts as a miss).
        if (!matchTrigger(def.triggers, input)) {
          result.unmatched = true;
          state.misses = (state.misses ?? 0) + 1;
          if (state.misses >= 2 && canHandoff) {
            state.misses -= 1; // fallback() counts this miss
            Object.assign(state, { flowId: null, nodeId: null, awaiting: false });
            const r = fallback();
            if ('outputs' in r) return r;
            cursor = r;
            consumed = true;
          }
        }
        if (!consumed && !matchTrigger(def.triggers, input)) {
          say({
            text: state.lastFallback === 0 ? 'Please pick one of the options below.' : render(def.settings.fallback.message || 'Please pick one of the options below.', scope()),
            buttons: [
              ...node.data.buttons.map(({ id, label, url }) => ({ id, label, ...(url ? { url } : {}) })),
              ...(menu && flow.id !== menu.flowId ? [{ id: MENU_BACK, label: BACK_LABEL }] : []),
            ],
            prompt: { nodeId: node.id, kind: 'buttons' },
          });
          state.lastFallback = state.lastFallback === 0 ? 1 : 0;
          return finish('awaiting');
        }
        state.awaiting = false;
      }
    }
  }

  // 2. Triggers, then welcome, then fallback.
  if (!consumed) {
    Object.assign(state, { flowId: null, nodeId: null, awaiting: false, retries: 0 });
    const t = said ? matchTrigger(def.triggers, input) : null;
    if (t) cursor = markStarted(startOf(def, t.flowId), t.id);
    else if (ctx.firstContact && !ctx.quiet && def.settings.welcomeFlowId) cursor = markStarted(startOf(def, def.settings.welcomeFlowId), 'welcome');
    else if (menu && MENU_WORDS.has(said)) cursor = startMenu();
    else {
      if (!said) return finish('idle');
      // Outside an active session the bot stays quiet on unmatched input.
      if (ctx.quiet || (ctx.inSession === false && !ctx.firstContact)) { result.unmatched = !ctx.quiet; return finish('idle'); }
      const r = fallback();
      if ('outputs' in r) return r;
      cursor = r;
    }
    if (!cursor) return finish('completed');
  }

  // 3. Execute until a node waits for input or the run ends.
  for (let step = 0; cursor; step++) {
    if (step >= MAX_STEPS) return finish('step_limit');
    const flow = findFlow(def, cursor.flowId);
    const node = findNode(flow, cursor.nodeId);
    if (!flow || !node) return finish('completed');
    trace.push({ flowId: flow.id, nodeId: node.id });
    state.flowId = flow.id;
    state.nodeId = node.id;
    const to = (next: string | undefined): Cursor | null => (next ? { flowId: flow.id, nodeId: next } : null);
    const vars = scope();

    switch (node.type) {
      case 'message':
        say({
          text: render(node.data.text, vars),
          ...(node.data.mediaUrl ? { mediaUrl: node.data.mediaUrl, mediaType: node.data.mediaType ?? 'image' } : {}),
          ...(node.data.delayMs ? { delayMs: node.data.delayMs } : {}),
        });
        cursor = to(node.data.next);
        break;
      case 'buttons':
        say({
          text: render(node.data.text, vars),
          buttons: [
            ...node.data.buttons.map(({ id, label, url }) => ({ id, label, ...(url ? { url } : {}) })),
            ...(menu && flow.id !== menu.flowId ? [{ id: MENU_BACK, label: BACK_LABEL }] : []),
          ],
          prompt: { nodeId: node.id, kind: 'buttons' },
        });
        state.awaiting = true;
        state.retries = 0;
        return finish('awaiting');
      case 'question':
        say({
          text: render(node.data.text, vars),
          ...(node.data.validation === 'choice' && node.data.choices?.length
            ? { buttons: node.data.choices.map((c, i) => ({ id: `c${i}`, label: c })) }
            : {}),
          prompt: { nodeId: node.id, kind: 'question', variable: node.data.variable, inputType: node.data.validation },
        });
        state.awaiting = true;
        state.retries = 0;
        return finish('awaiting');
      case 'condition': {
        const hit = node.data.rules.find((r) => evalRule(r.op, vars[r.variable], render(r.value, vars)));
        cursor = to(hit ? hit.next : node.data.elseNext);
        break;
      }
      case 'set':
        for (const a of node.data.assignments) state.vars[a.variable] = render(a.value, vars).slice(0, 500);
        cursor = to(node.data.next);
        break;
      case 'api': {
        let ok = false;
        if (ctx.fetchJson) {
          try {
            const headers = Object.fromEntries(
              node.data.headers.filter((h) => h.key.trim()).map((h) => [h.key.trim(), render(h.value, vars, ctx.secrets)]),
            );
            const json = await ctx.fetchJson({
              method: node.data.method,
              url: render(node.data.url, vars),
              headers,
              ...(node.data.method === 'POST' && node.data.body ? { body: render(node.data.body, vars, ctx.secrets) } : {}),
              timeoutMs: node.data.timeoutMs,
            });
            for (const m of node.data.map) state.vars[m.variable] = stringify(readPath(json, m.path));
            ok = true;
          } catch {
            ok = false;
          }
        }
        cursor = to(ok ? node.data.next : node.data.onError ?? node.data.next);
        break;
      }
      case 'handoff': {
        result.handoff = {
          target: node.data.target ?? def.settings.handoff.target,
          message: handoffText(def, ctx, node.data.message || def.settings.handoff.message),
        };
        say({ text: render(result.handoff.message, vars), handoff: result.handoff.target });
        return finish('handoff');
      }
      case 'jump':
        cursor = startOf(def, node.data.flowId);
        break;
      case 'end':
        if (node.data.message) say({ text: render(node.data.message, vars) });
        return done(node.data.offerMenu !== false);
    }
  }
  return done();
};

// ── "After each answer" menu ─────────────────────────────────────────────────

export const MENU = '__menu';
const MENU_AGENT = '__agent';
const MENU_DONE = '__done';
const MENU_BACK = '__back';
const BACK_LABEL = 'Back to menu';
const MENU_WORDS = new Set(['menu', 'main menu', 'back to menu', 'options']);
const ESCALATE = '__escalate';
const ESC_YES = '__esc_yes';
const ESC_NO = '__esc_no';
const FALLBACK_ALT = "Hmm, I'm not sure I follow. Here's what I can help with:";
// Built-in commands (every bot; can be turned off in Advanced). Includes a few common synonyms.
const HELP_WORDS = new Set(['help', 'menu', 'main menu', 'start', 'options', 'back to menu', 'ayuda', 'aide', 'hilfe', 'madad']);
const RESTART_WORDS = new Set(['restart', 'start over', 'reset']);
const AGENT_WORDS = new Set(['agent', 'human', 'talk to a person', 'talk to someone', 'real person', 'operator', 'representative']);
const QF_SKIP = '__qf_skip';
const QF_MENU = '__qf_menu';
const QF_AGENT = '__qf_agent';
const QFAIL_BUTTONS: OutputButton[] = [{ id: QF_SKIP, label: 'Skip this question' }, { id: QF_MENU, label: 'Main menu' }, { id: QF_AGENT, label: 'Talk to a person' }];

interface MenuSpec { afterAnswer: boolean; flowId: string; prompt: string; goodbye: string; buttons: OutputButton[]; targets: Map<string, string> }

/**
 * The main menu = the choices of the first "Offer choices" step in the menu
 * flow (the welcome flow unless configured), plus "Talk to a person" and
 * "That's all". Null when the setting is off or there is nothing to offer.
 */
export const menuSpec = (def: BotDefinition): MenuSpec | null => {
  const aa = def.settings.afterAnswer;
  const flow = findFlow(def, aa?.flowId || def.settings.welcomeFlowId);
  if (!flow) return null;
  // First buttons step reachable from the start (breadth-first).
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const queue = [flow.startNodeId];
  const seen = new Set<string>();
  let choices: NodeOf<'buttons'> | undefined;
  while (queue.length && !choices) {
    const n = byId.get(queue.shift()!);
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id);
    if (n.type === 'buttons') choices = n;
    else if (n.type === 'message' || n.type === 'set') { if (n.data.next) queue.push(n.data.next); }
  }
  const options = (choices?.data.buttons ?? []).filter((b) => b.next && !b.url && b.label.trim());
  const targets = new Map(options.map((b) => [b.id, b.next!]));
  const buttons: OutputButton[] = options.map((b) => ({ id: b.id, label: b.label }));
  const hasPerson = options.some((b) => /\b(person|human|agent|team)\b/i.test(b.label));
  // Same rule as runTurn's canHandoff: no hand-over when the fallback is 'none'.
  if (!hasPerson && def.settings.fallback.mode !== 'none') buttons.push({ id: MENU_AGENT, label: 'Talk to a person' });
  buttons.push({ id: MENU_DONE, label: "That's all" });
  if (!options.length) return null;
  return { afterAnswer: !!aa?.enabled, flowId: flow.id, prompt: aa?.prompt || 'Anything else I can help with?', goodbye: aa?.goodbye || 'Glad I could help! Message me any time.', buttons, targets };
};

const pickButton = (buttons: OutputButton[], input: string): OutputButton | undefined => {
  const s = input.trim();
  const idx = /^\d+$/.test(s) ? Number(s) - 1 : -1;
  return buttons[idx] ?? buttons.find((b) => normalize(b.label) === normalize(s));
};

const handoffText = (def: BotDefinition, ctx: TurnContext, message: string): string =>
  ctx.inHours || !def.settings.businessHours.enabled ? message : def.settings.businessHours.offlineMessage || message;

/** Is `now` inside the configured business hours? (Disabled → always true.) */
export const isWithinBusinessHours = (bh: BotDefinition['settings']['businessHours'], now = new Date()): boolean => {
  if (!bh.enabled) return true;
  let day: number, minutes: number;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: bh.timezone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    minutes = Number(get('hour')) * 60 + Number(get('minute'));
  } catch {
    day = now.getUTCDay();
    minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  }
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return bh.days.some((d) => d.day === day && minutes >= toMin(d.start) && minutes < toMin(d.end));
};
