import { MessageSquare, ListChecks, HelpCircle, GitBranch, Variable, Globe, UserRound, CornerDownRight, CircleStop, type LucideIcon } from 'lucide-react';
import type { BotDefinition, BotFlow, BotNode, BotTrigger, NodeDataMap, NodeType } from './types.js';

export const uid = (prefix = '') => `${prefix}${Math.random().toString(36).slice(2, 8)}`;

export interface NodeMeta {
  label: string;
  help: string;
  icon: LucideIcon;
  tone: string;
  /** Hidden behind "More steps" in the add menu. */
  advanced?: boolean;
}

export const NODE_META: Record<NodeType, NodeMeta> = {
  message: { label: 'Send a message', help: 'Text, an image or a file.', icon: MessageSquare, tone: 'text-primary bg-primary/10' },
  buttons: { label: 'Offer choices', help: 'Buttons the person can pick from.', icon: ListChecks, tone: 'text-violet-500 bg-violet-500/10' },
  question: { label: 'Ask a question', help: 'Save the answer (name, email, date…).', icon: HelpCircle, tone: 'text-amber-500 bg-amber-500/10' },
  condition: { label: 'Check an answer', help: 'Go different ways depending on a saved answer.', icon: GitBranch, tone: 'text-sky-500 bg-sky-500/10' },
  handoff: { label: 'Hand over to a person', help: 'Open a support ticket or let your team reply.', icon: UserRound, tone: 'text-emerald-500 bg-emerald-500/10' },
  jump: { label: 'Go to another flow', help: 'Continue in a different flow.', icon: CornerDownRight, tone: 'text-muted bg-ink/5' },
  end: { label: 'End the conversation', help: 'Optionally say goodbye.', icon: CircleStop, tone: 'text-rose-500 bg-rose-500/10' },
  set: { label: 'Remember a value', help: 'Save something for later in the chat.', icon: Variable, tone: 'text-muted bg-ink/5', advanced: true },
  api: { label: 'Call an API', help: 'Fetch data from your system (HTTPS).', icon: Globe, tone: 'text-muted bg-ink/5', advanced: true },
};

export const defaultData = <K extends NodeType>(type: K): NodeDataMap[K] => {
  const d: { [T in NodeType]: NodeDataMap[T] } = {
    message: { text: '' },
    buttons: { text: 'What would you like to do?', buttons: [{ id: uid('b'), label: 'Option 1' }, { id: uid('b'), label: 'Option 2' }] },
    question: { text: 'What is your email?', variable: 'email', validation: 'email', retries: 2, errorText: 'That doesn’t look right — please try again.' },
    condition: { rules: [{ id: uid('r'), variable: '', op: 'eq', value: '' }] },
    set: { assignments: [{ variable: '', value: '' }] },
    api: { method: 'GET', url: 'https://', headers: [], timeoutMs: 5000, map: [] },
    handoff: { message: '' },
    jump: { flowId: '' },
    end: { message: '' },
  };
  return structuredClone(d[type]);
};

export const makeNode = (type: NodeType, position = { x: 0, y: 0 }): BotNode => ({ id: uid('n'), type, position, data: defaultData(type) }) as BotNode;

/** Outgoing connections of a node: handle id, label, current target. */
export interface Outlet { handle: string; label: string; target?: string | undefined }
export const outletsOf = (n: BotNode): Outlet[] => {
  switch (n.type) {
    case 'message': case 'set': return [{ handle: 'next', label: 'Then', target: n.data.next }];
    case 'question': return [{ handle: 'next', label: 'Answered', target: n.data.next }, { handle: 'onFail', label: 'Gave up', target: n.data.onFail }];
    case 'buttons': return [...n.data.buttons.filter((b) => !b.url).map((b) => ({ handle: `btn:${b.id}`, label: b.label || 'Button', target: b.next })), { handle: 'next', label: 'Typed something else', target: n.data.next }];
    case 'condition': return [...n.data.rules.map((r, i) => ({ handle: `rule:${r.id}`, label: `Rule ${i + 1}`, target: r.next })), { handle: 'else', label: 'Otherwise', target: n.data.elseNext }];
    case 'api': return [{ handle: 'next', label: 'Success', target: n.data.next }, { handle: 'onError', label: 'Failed', target: n.data.onError }];
    default: return [];
  }
};

/** Return a copy of `n` with the outlet `handle` pointing at `target` (undefined = disconnect). */
export const connect = (n: BotNode, handle: string, target: string | undefined): BotNode => {
  const c = structuredClone(n) as BotNode;
  const d = c.data as unknown as Record<string, unknown>;
  const set = (k: string) => { if (target) d[k] = target; else delete d[k]; };
  if (handle.startsWith('btn:') && c.type === 'buttons') {
    const b = c.data.buttons.find((x) => x.id === handle.slice(4));
    if (b) { if (target) b.next = target; else delete b.next; }
  } else if (handle.startsWith('rule:') && c.type === 'condition') {
    const r = c.data.rules.find((x) => x.id === handle.slice(5));
    if (r) { if (target) r.next = target; else delete r.next; }
  } else if (handle === 'else') set('elseNext');
  else set(handle);
  return c;
};

/** Remove every reference to `nodeId` within a flow. */
export const detachTarget = (flow: BotFlow, nodeId: string): BotFlow => ({
  ...flow,
  nodes: flow.nodes.filter((n) => n.id !== nodeId).map((n) => outletsOf(n).reduce((acc, o) => (o.target === nodeId ? connect(acc, o.handle, undefined) : acc), n)),
});

export const summaryOf = (n: BotNode, def: BotDefinition): string => {
  switch (n.type) {
    case 'message': return n.data.text || (n.data.mediaUrl ? 'Attachment' : 'Empty message');
    case 'buttons': return n.data.text;
    case 'question': return `${n.data.text} → {{${n.data.variable || '?'}}}`;
    case 'condition': return n.data.rules.map((r) => `${r.variable || '?'} ${OP_LABEL[r.op]} ${r.value}`).join(' · ') || 'No rules';
    case 'set': return n.data.assignments.map((a) => `${a.variable} = ${a.value}`).join(', ');
    case 'api': return `${n.data.method} ${n.data.url}`;
    case 'handoff': return n.data.message || 'Uses the default hand-over message';
    case 'jump': return def.flows.find((f) => f.id === n.data.flowId)?.name ?? 'Choose a flow';
    case 'end': return n.data.message || 'Ends quietly';
  }
};

export const OP_LABEL: Record<string, string> = { eq: 'is', neq: 'is not', contains: 'contains', gt: '>', lt: '<', exists: 'is set', not_exists: 'is empty' };

export const TRIGGER_KINDS: { value: string; label: string; help: string; advanced?: boolean }[] = [
  { value: 'phrases', label: 'Says something like', help: 'Matches similar wording and small typos.' },
  { value: 'keyword:contains', label: 'Message contains', help: 'Matches when any of these words appear.' },
  { value: 'keyword:exact', label: 'Message is exactly', help: 'The whole message must match (ignores case).' },
  { value: 'keyword:startsWith', label: 'Message starts with', help: 'Matches the beginning of the message.' },
  { value: 'pattern', label: 'Advanced pattern', help: 'A safe regular expression (max 200 characters).', advanced: true },
];
export const triggerKind = (t: BotTrigger) => (t.type === 'keyword' ? `keyword:${t.match ?? 'contains'}` : t.type);
export const withKind = (t: BotTrigger, kind: string): BotTrigger => {
  const [type, match] = kind.split(':') as [BotTrigger['type'], BotTrigger['match']];
  const next: BotTrigger = { ...t, type };
  if (type === 'keyword' && match) next.match = match; else delete next.match;
  return next;
};

export const SYSTEM_VARS = ['user.name', 'user.email', 'conversation.id', 'bot.name', 'time.now', 'date.today'];

/** Variables usable in this bot (declared + produced by steps). */
export const knownVariables = (def: BotDefinition): string[] => {
  const s = new Set(def.variables.map((v) => v.key));
  for (const f of def.flows) for (const n of f.nodes) {
    if (n.type === 'question' && n.data.variable) s.add(n.data.variable);
    if (n.type === 'buttons' && n.data.saveAs) s.add(n.data.saveAs);
    if (n.type === 'set') n.data.assignments.forEach((a) => a.variable && s.add(a.variable));
    if (n.type === 'api') n.data.map.forEach((m) => m.variable && s.add(m.variable));
  }
  return [...s];
};

/** Virtual Start node id on the canvas; drag-and-drop MIME type for the step palette. */
export const START_ID = '__start';
export const DND_TYPE = 'application/x-bot-step';
