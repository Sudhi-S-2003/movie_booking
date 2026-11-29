/**
 * Chatbot v2 definition: the single JSON document a bot author edits
 * (draft) and publishes (immutable BotVersion). Validated with zod on every
 * write; graph-level rules live in engine/validate.ts.
 */
import { z } from 'zod';

const id = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Invalid id');
const ref = id.optional();
const text = (max = 2000) => z.string().max(max);
export const VAR_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const varKey = z.string().regex(VAR_KEY, 'Use lowercase letters, digits and _ (start with a letter)');

export const NODE_TYPES = ['message', 'buttons', 'question', 'condition', 'set', 'api', 'handoff', 'jump', 'end'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

const position = z.object({ x: z.number().finite(), y: z.number().finite() });

const messageData = z.object({
  text: text(),
  mediaUrl: z.string().max(1000).optional(), // checked by validate (drafts may be half-typed)
  mediaType: z.enum(['image', 'file']).optional(),
  delayMs: z.number().int().min(0).max(3000).optional(),
  next: ref,
});
const buttonsData = z.object({
  text: text(),
  buttons: z
    .array(z.object({ id, label: z.string().max(40), next: ref, url: z.string().max(1000).optional() }))
    .max(10),
  saveAs: varKey.optional(),
  next: ref,
});
export const VALIDATIONS = ['text', 'number', 'email', 'phone', 'date', 'choice'] as const;
const questionData = z.object({
  text: text(),
  variable: varKey.or(z.literal('')),
  validation: z.enum(VALIDATIONS),
  choices: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  retries: z.number().int().min(0).max(5),
  errorText: text(500),
  next: ref,
  onFail: ref,
});
export const CONDITION_OPS = ['eq', 'neq', 'contains', 'gt', 'lt', 'exists', 'not_exists'] as const;
const conditionData = z.object({
  rules: z
    .array(z.object({ id, variable: z.string().max(60), op: z.enum(CONDITION_OPS), value: z.string().max(200), next: ref }))
    .max(10),
  elseNext: ref,
});
const setData = z.object({
  assignments: z.array(z.object({ variable: varKey, value: z.string().max(500) })).max(20),
  next: ref,
});
const apiData = z.object({
  method: z.enum(['GET', 'POST']),
  url: z.string().max(1000),
  headers: z.array(z.object({ key: z.string().max(100), value: z.string().max(1000) })).max(10),
  body: z.string().max(4000).optional(),
  timeoutMs: z.number().int().min(500).max(8000),
  map: z.array(z.object({ variable: varKey, path: z.string().max(200) })).max(20),
  next: ref,
  onError: ref,
});
const handoffData = z.object({ message: text(1000), target: z.enum(['ticket', 'member']).optional() });
const jumpData = z.object({ flowId: z.string().max(40) });
const endData = z.object({ message: text(1000).optional(), /** Offer the main menu again afterwards (default true). */ offerMenu: z.boolean().optional() });

const node = <T extends NodeType, D extends z.ZodType>(type: T, data: D) =>
  z.object({ id, type: z.literal(type), position, data });

export const nodeSchema = z.discriminatedUnion('type', [
  node('message', messageData),
  node('buttons', buttonsData),
  node('question', questionData),
  node('condition', conditionData),
  node('set', setData),
  node('api', apiData),
  node('handoff', handoffData),
  node('jump', jumpData),
  node('end', endData),
]);

export const flowSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  startNodeId: z.string().max(40),
  nodes: z.array(nodeSchema).max(200),
});

export const TRIGGER_TYPES = ['keyword', 'pattern', 'phrases'] as const;
export const triggerSchema = z.object({
  id,
  type: z.enum(TRIGGER_TYPES),
  match: z.enum(['exact', 'contains', 'startsWith']).optional(),
  values: z.array(z.string().trim().min(1).max(200)).max(50),
  flowId: z.string().max(40),
  priority: z.number().int().min(0).max(100),
  enabled: z.boolean(),
});

export const variableSchema = z.object({
  key: varKey,
  type: z.enum(['text', 'number', 'boolean', 'date']),
  default: z.string().max(500).optional(),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
export const settingsSchema = z.object({
  welcomeFlowId: z.string().max(40).optional(),
  fallback: z.object({
    mode: z.enum(['message', 'flow', 'handoff', 'none']),
    message: text(1000),
    flowId: z.string().max(40).optional(),
  }),
  businessHours: z.object({
    enabled: z.boolean(),
    timezone: z.string().max(60),
    days: z.array(z.object({ day: z.number().int().min(0).max(6), start: hhmm, end: hhmm })).max(14),
    offlineMessage: text(1000),
  }),
  handoff: z.object({
    target: z.enum(['ticket', 'member']),
    message: text(1000),
  }),
  sessionTimeoutMinutes: z.number().int().min(5).max(1440),
  /** "After each answer": offer the main menu (welcome flow choices) + "Talk to a person" + "That's all". */
  afterAnswer: z.object({ enabled: z.boolean(), prompt: text(300), goodbye: text(300), flowId: z.string().max(40).optional() }).optional(),
  /** Built-in commands: help/menu/start/options, restart, agent/human (default on). */
  builtins: z.object({ enabled: z.boolean() }).optional(),
});

export const definitionSchema = z.object({
  settings: settingsSchema,
  variables: z.array(variableSchema).max(100),
  triggers: z.array(triggerSchema).max(500),
  flows: z.array(flowSchema).max(300),
});

export type BotNode = z.infer<typeof nodeSchema>;
export type BotFlow = z.infer<typeof flowSchema>;
export type BotTrigger = z.infer<typeof triggerSchema>;
export type BotVariable = z.infer<typeof variableSchema>;
export type BotSettings = z.infer<typeof settingsSchema>;
export type BotDefinition = z.infer<typeof definitionSchema>;
export type NodeOf<T extends NodeType> = Extract<BotNode, { type: T }>;

export const emptyDefinition = (): BotDefinition => ({
  settings: {
    fallback: { mode: 'message', message: "Sorry, I didn't get that — choose an option or type \"help\"." },
    businessHours: { enabled: false, timezone: 'UTC', days: [], offlineMessage: "We're offline right now — we'll get back to you soon." },
    handoff: { target: 'ticket', message: 'Connecting you with our team. Someone will reply here shortly.' },
    sessionTimeoutMinutes: 30,
    afterAnswer: { enabled: true, prompt: "Anything else I can help with?", goodbye: "Glad I could help! Message me any time." },
  },
  variables: [],
  triggers: [],
  flows: [],
});
