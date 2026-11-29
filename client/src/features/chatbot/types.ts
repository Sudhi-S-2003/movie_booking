// Mirrors server/src/modules/chatbot/definition.schema.ts (keep in sync).

export type NodeType = 'message' | 'buttons' | 'question' | 'condition' | 'set' | 'api' | 'handoff' | 'jump' | 'end';
export type Validation = 'text' | 'number' | 'email' | 'phone' | 'date' | 'choice';
export type ConditionOp = 'eq' | 'neq' | 'contains' | 'gt' | 'lt' | 'exists' | 'not_exists';

export interface Position { x: number; y: number }
export interface ButtonItem { id: string; label: string; next?: string; url?: string }
export interface Rule { id: string; variable: string; op: ConditionOp; value: string; next?: string }

export interface NodeDataMap {
  message: { text: string; mediaUrl?: string; mediaType?: 'image' | 'file'; delayMs?: number; next?: string };
  buttons: { text: string; buttons: ButtonItem[]; saveAs?: string; next?: string };
  question: { text: string; variable: string; validation: Validation; choices?: string[]; retries: number; errorText: string; next?: string; onFail?: string };
  condition: { rules: Rule[]; elseNext?: string };
  set: { assignments: { variable: string; value: string }[]; next?: string };
  api: { method: 'GET' | 'POST'; url: string; headers: { key: string; value: string }[]; body?: string; timeoutMs: number; map: { variable: string; path: string }[]; next?: string; onError?: string };
  handoff: { message: string; target?: 'ticket' | 'member' };
  jump: { flowId: string };
  end: { message?: string; offerMenu?: boolean };
}
export type BotNode = { [K in NodeType]: { id: string; type: K; position: Position; data: NodeDataMap[K] } }[NodeType];
export type NodeOf<K extends NodeType> = Extract<BotNode, { type: K }>;

export interface BotFlow { id: string; name: string; startNodeId: string; nodes: BotNode[] }
export type TriggerType = 'keyword' | 'pattern' | 'phrases';
export interface BotTrigger { id: string; type: TriggerType; match?: 'exact' | 'contains' | 'startsWith'; values: string[]; flowId: string; priority: number; enabled: boolean }
export interface BotVariable { key: string; type: 'text' | 'number' | 'boolean' | 'date'; default?: string }
export interface BotSettings {
  welcomeFlowId?: string;
  fallback: { mode: 'message' | 'flow' | 'handoff' | 'none'; message: string; flowId?: string };
  businessHours: { enabled: boolean; timezone: string; days: { day: number; start: string; end: string }[]; offlineMessage: string };
  handoff: { target: 'ticket' | 'member'; message: string };
  sessionTimeoutMinutes: number;
  afterAnswer?: { enabled: boolean; prompt: string; goodbye: string; flowId?: string };
  builtins?: { enabled: boolean };
}
export interface BotDefinition { settings: BotSettings; variables: BotVariable[]; triggers: BotTrigger[]; flows: BotFlow[] }

export type BotStatus = 'draft' | 'live' | 'paused';
export interface Channels { inApp: boolean; widget: boolean; api: boolean }
export interface Bot {
  id: string; ownerId: string; name: string; description: string; avatarUrl: string; language: string;
  status: BotStatus; channels: Channels; liveVersion: number | null; draftRevision: number;
  secrets: { name: string; hint: string }[]; createdAt: string; updatedAt: string;
  flowCount?: number; triggerCount?: number;
}

export interface Issue { level: 'error' | 'warning'; code: string; message: string; flowId?: string; nodeId?: string; triggerId?: string }

export interface RunState { flowId: string | null; nodeId: string | null; awaiting: boolean; retries: number; vars: Record<string, string>; misses?: number; lastFallback?: number }
export interface BotOutput { text: string; mediaUrl?: string; mediaType?: 'image' | 'file'; buttons?: { id: string; label: string; url?: string }[]; delayMs?: number }
export interface TurnResult {
  outputs: BotOutput[]; state: RunState; outcome: 'awaiting' | 'completed' | 'handoff' | 'fallback' | 'step_limit' | 'idle';
  trace: { flowId: string; nodeId: string }[]; triggerId?: string; handoff?: { target: string; message: string }; unmatched?: boolean;
}

export interface Version { version: number; note: string; publishedBy: string; publishedAt: string; live: boolean }
export interface Analytics {
  days: number; runs: number; conversations: number; replies: number; completed: number; handoffs: number; dropped: number; active: number;
  completionRate: number; topTriggers: { triggerId: string; count: number }[];
  dropoff: { flowId: string | null; nodeId: string | null; count: number }[]; daily: { date: string; runs: number }[];
}
export interface Insight { level: 'tip' | 'warning' | 'good'; text: string; action?: { kind: 'create_answer'; text: string } | { kind: 'open_node'; flowId: string; nodeId: string } }
export interface FaqEntry { question: string; answer: string; keywords: string[] }
export type TemplateKey = 'blank' | 'faq' | 'lead' | 'booking' | 'support';
