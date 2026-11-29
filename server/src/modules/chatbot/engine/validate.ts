/**
 * Graph-level validation of a bot definition. Errors block publishing;
 * warnings are shown in the editor. Pure — shared by the API and tests.
 */
import { isSafePattern } from '../../../utils/safeRegex.util.js';
import type { BotDefinition, BotFlow, BotNode } from '../definition.schema.js';
import { normalize, orderTriggers } from './match.js';
import { referencedVariables, SYSTEM_VARIABLES } from './template.js';

export interface Issue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  flowId?: string;
  nodeId?: string;
  triggerId?: string;
}

/** Outgoing same-flow edges of a node. */
export const edgesOf = (node: BotNode): string[] => {
  const d = node.data as Record<string, unknown>;
  const out: (string | undefined)[] = [];
  switch (node.type) {
    case 'message': case 'set': out.push(node.data.next); break;
    case 'buttons': out.push(node.data.next, ...node.data.buttons.map((b) => b.next)); break;
    case 'question': out.push(node.data.next, node.data.onFail); break;
    case 'condition': out.push(node.data.elseNext, ...node.data.rules.map((r) => r.next)); break;
    case 'api': out.push(node.data.next, node.data.onError); break;
    default: void d;
  }
  return out.filter((x): x is string => !!x);
};

const HTTPS_URL = /^https:\/\/\S+$/i;

const isInputNode =(n: BotNode) => n.type === 'question' || n.type === 'buttons';

const nodeTexts = (n: BotNode): string[] => {
  switch (n.type) {
    case 'message': case 'buttons': case 'question': return [n.data.text];
    case 'handoff': return [n.data.message];
    case 'end': return n.data.message ? [n.data.message] : [];
    case 'set': return n.data.assignments.map((a) => a.value);
    case 'api': return [n.data.url, n.data.body ?? '', ...n.data.headers.map((h) => h.value)];
    case 'condition': return n.data.rules.map((r) => r.value);
    default: return [];
  }
};

export const validateDefinition = (def: BotDefinition): Issue[] => {
  const issues: Issue[] = [];
  const err = (code: string, message: string, at: Partial<Issue> = {}) => issues.push({ level: 'error', code, message, ...at });
  const warn = (code: string, message: string, at: Partial<Issue> = {}) => issues.push({ level: 'warning', code, message, ...at });
  const flows = new Map(def.flows.map((f) => [f.id, f]));
  const flowName = (id: string | undefined) => (id && flows.get(id)?.name) || id || '—';

  // Unique ids.
  if (flows.size !== def.flows.length) err('duplicate_flow', 'Two flows share an id');
  const triggerIds = new Set<string>();
  for (const t of def.triggers) {
    if (triggerIds.has(t.id)) err('duplicate_trigger', 'Two triggers share an id', { triggerId: t.id });
    triggerIds.add(t.id);
  }

  // Settings references.
  const s = def.settings;
  if (s.welcomeFlowId && !flows.has(s.welcomeFlowId)) err('missing_flow', 'Welcome flow no longer exists');
  if (s.fallback.mode === 'flow' && !flows.has(s.fallback.flowId ?? '')) err('missing_flow', 'Fallback flow is not set or no longer exists');
  if (s.businessHours.enabled && s.businessHours.days.length === 0) warn('business_hours', 'Business hours are on but no days are configured — the bot is always "offline"');
  if (!def.triggers.some((t) => t.enabled) && !s.welcomeFlowId) err('no_entry', 'Add at least one trigger or a welcome flow');

  // Variables.
  const declared = new Set(def.variables.map((v) => v.key));
  if (declared.size !== def.variables.length) err('duplicate_variable', 'Two variables share a name');
  const known = new Set<string>([...declared, ...SYSTEM_VARIABLES]);
  for (const f of def.flows) for (const n of f.nodes) {
    if (n.type === 'question' && n.data.variable) known.add(n.data.variable);
    if (n.type === 'buttons' && n.data.saveAs) known.add(n.data.saveAs);
    if (n.type === 'set') n.data.assignments.forEach((a) => known.add(a.variable));
    if (n.type === 'api') n.data.map.forEach((m) => known.add(m.variable));
  }

  // Triggers.
  for (const t of def.triggers) {
    if (t.enabled && !t.values.length) err('empty_trigger', 'Add at least one phrase', { triggerId: t.id });
    if (!flows.has(t.flowId)) err('missing_flow', `Trigger "${t.values[0] ?? ''}" points to a missing flow`, { triggerId: t.id });
    if (t.type === 'pattern')
      for (const v of t.values)
        if (!isSafePattern(v) || !compiles(v)) err('unsafe_pattern', `Pattern "${v.slice(0, 40)}" is invalid or too complex (no nested quantifiers / back-references, ≤ 200 chars)`, { triggerId: t.id });
  }
  issues.push(...triggerConflicts(def));

  // Flows.
  for (const f of def.flows) validateFlow(f, def, flows, known, err, warn, flowName);

  // Cycles that never wait for input (across jumps too).
  for (const c of findSilentCycles(def)) err('silent_cycle', `Loop without a question or buttons step in "${flowName(c.flowId)}" — it would run forever`, c);

  return issues;
};

const compiles = (p: string) => { try { new RegExp(p, 'i'); return true; } catch { return false; } };

type Report = (code: string, message: string, at?: Partial<Issue>) => void;

const validateFlow = (f: BotFlow, _def: BotDefinition, flows: Map<string, BotFlow>, known: Set<string>, err: Report, warn: Report, flowName: (id?: string) => string) => {
  const nodes = new Map(f.nodes.map((n) => [n.id, n]));
  const at = (n?: BotNode) => ({ flowId: f.id, ...(n ? { nodeId: n.id } : {}) });
  if (nodes.size !== f.nodes.length) err('duplicate_node', 'Two steps share an id', at());
  if (!f.nodes.length) { err('empty_flow', `Flow "${f.name}" has no steps`, at()); return; }
  if (!nodes.has(f.startNodeId)) err('missing_start', `Flow "${f.name}" has no valid start step`, at());

  for (const n of f.nodes) {
    for (const target of edgesOf(n)) if (!nodes.has(target)) err('missing_target', 'A connection points to a deleted step', at(n));
    switch (n.type) {
      case 'message':
        if (!n.data.text.trim() && !n.data.mediaUrl) err('empty_message', 'Message is empty', at(n));
        if (n.data.mediaUrl && !HTTPS_URL.test(n.data.mediaUrl)) err('bad_url', 'Attachment link must be an https:// address', at(n));
        break;
      case 'buttons':
        if (!n.data.buttons.length) err('no_buttons', 'Add at least one button', at(n));
        if (!n.data.text.trim()) err('empty_message', 'Buttons need a prompt text', at(n));
        if (n.data.buttons.some((b) => !b.label.trim())) err('empty_button', 'A choice has no text', at(n));
        if (n.data.buttons.some((b) => b.url && !HTTPS_URL.test(b.url))) err('bad_url', 'A choice link must be an https:// address', at(n));
        for (const b of n.data.buttons) if (!b.next && !b.url) warn('dead_button', `Button "${b.label}" ends the conversation`, at(n));
        break;
      case 'question':
        if (!n.data.variable) err('no_variable', 'Choose a variable to save the answer to', at(n));
        if (n.data.validation === 'choice' && !n.data.choices?.length) err('no_choices', 'Add the allowed choices', at(n));
        break;
      case 'condition':
        if (!n.data.rules.length) err('no_rules', 'Add at least one rule', at(n));
        for (const r of n.data.rules) if (!r.variable) err('no_variable', 'A rule has no variable', at(n));
        break;
      case 'api':
        if (!/^https:\/\//i.test(n.data.url.trim())) err('api_https', 'API URL must start with https://', at(n));
        break;
      case 'jump':
        if (!flows.has(n.data.flowId)) err('missing_flow', 'Jump target flow no longer exists', at(n));
        else if (n.data.flowId === f.id) warn('self_jump', 'Jumps to the start of its own flow', at(n));
        break;
      default:
        break;
    }
    for (const t of nodeTexts(n))
      for (const v of referencedVariables(t))
        if (!v.startsWith('secret.') && !known.has(v)) warn('unknown_variable', `Unknown variable {{${v}}}`, at(n));
  }

  // Reachability from the start node.
  const seen = new Set<string>();
  const stack = nodes.has(f.startNodeId) ? [f.startNodeId] : [];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const n = nodes.get(id);
    if (n) stack.push(...edgesOf(n));
  }
  for (const n of f.nodes) if (!seen.has(n.id)) warn('unreachable', 'Step is not connected to the start of the flow', at(n));
  void flowName;
};

/**
 * Detect cycles made only of non-input nodes. Graph nodes are `flow:node`;
 * a jump links to the target flow's start node.
 */
export const findSilentCycles = (def: BotDefinition): { flowId: string; nodeId: string }[] => {
  const key = (f: string, n: string) => `${f}\u0000${n}`;
  const adj = new Map<string, string[]>();
  const meta = new Map<string, { flowId: string; nodeId: string }>();
  for (const f of def.flows) {
    for (const n of f.nodes) {
      if (isInputNode(n)) continue; // input breaks the turn: not part of a silent cycle
      const k = key(f.id, n.id);
      meta.set(k, { flowId: f.id, nodeId: n.id });
      const targets = edgesOf(n).map((t) => key(f.id, t));
      if (n.type === 'jump') {
        const tf = def.flows.find((x) => x.id === n.data.flowId);
        if (tf) targets.push(key(tf.id, tf.startNodeId));
      }
      adj.set(k, targets);
    }
  }
  const color = new Map<string, 0 | 1 | 2>();
  const found: { flowId: string; nodeId: string }[] = [];
  const visit = (start: string) => {
    // Iterative DFS (graphs are small, but avoid recursion limits).
    const stack: { k: string; i: number }[] = [{ k: start, i: 0 }];
    color.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = adj.get(top.k) ?? [];
      if (top.i < next.length) {
        const t = next[top.i++]!;
        if (!adj.has(t)) continue; // input node or missing
        const c = color.get(t) ?? 0;
        if (c === 1) { const m = meta.get(t); if (m) found.push(m); }
        else if (c === 0) { color.set(t, 1); stack.push({ k: t, i: 0 }); }
      } else {
        color.set(top.k, 2);
        stack.pop();
      }
    }
  };
  for (const k of adj.keys()) if (!color.get(k)) visit(k);
  return found;
};

/** Same keyword in two triggers, or an exact/startsWith keyword shadowed by an earlier "contains". */
export const triggerConflicts = (def: BotDefinition): Issue[] => {
  const out: Issue[] = [];
  const ordered = orderTriggers(def.triggers.filter((t) => t.enabled && t.type === 'keyword'));
  const seen = new Map<string, string>();
  for (const t of ordered) {
    for (const raw of t.values) {
      const v = normalize(raw);
      const prevId = seen.get(v);
      if (prevId && prevId !== t.id) out.push({ level: 'warning', code: 'trigger_conflict', message: `Keyword "${raw}" is used by another trigger with higher priority`, triggerId: t.id });
      else seen.set(v, t.id);
    }
  }
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i]!;
    if ((a.match ?? 'contains') !== 'contains') continue;
    for (const b of ordered.slice(i + 1)) {
      if (b.id === a.id) continue;
      for (const bv of b.values)
        if (a.values.some((av) => ` ${normalize(bv)} `.includes(` ${normalize(av)} `)))
          out.push({ level: 'warning', code: 'trigger_shadowed', message: `"${bv}" will always be caught first by "${a.values[0]}" (higher priority, contains)`, triggerId: b.id });
    }
  }
  return out;
};

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === 'error');
