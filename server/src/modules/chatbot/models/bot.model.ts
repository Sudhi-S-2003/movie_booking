/**
 * Chatbot v2 persistence.
 *
 *   Bot         — the editable bot: profile, channels, draft definition, live version pointer
 *   BotVersion  — immutable published snapshots (runtime reads these)
 *   BotSession  — one run of the bot in a conversation; also the analytics record
 *   BotInbox    — per-incoming-message idempotency keys (TTL)
 *
 * Definitions are validated with zod (definition.schema.ts) before every
 * write, so they are stored as Mixed.
 */
import mongoose, { Schema } from 'mongoose';
import type { BotDefinition } from '../definition.schema.js';

export const BOT_STATUSES = ['draft', 'live', 'paused'] as const;
export type BotStatus = (typeof BOT_STATUSES)[number];
export const CHANNELS = ['inApp', 'widget', 'api'] as const;
export type Channel = (typeof CHANNELS)[number];

export interface IBotSecret { name: string; valueEnc: string; hint: string }

export interface IBot {
  ownerId: mongoose.Types.ObjectId;
  name: string;
  description: string;
  avatarUrl: string;
  language: string;
  status: BotStatus;
  channels: Record<Channel, boolean>;
  draft: BotDefinition;
  draftRevision: number;
  liveVersion: number | null;
  secrets: IBotSecret[];
  createdAt: Date;
  updatedAt: Date;
}

const BotSchema = new Schema<IBot>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', maxlength: 300 },
    avatarUrl: { type: String, default: '' },
    language: { type: String, default: 'en' },
    status: { type: String, enum: BOT_STATUSES, default: 'draft' },
    channels: {
      inApp: { type: Boolean, default: true },
      widget: { type: Boolean, default: false },
      api: { type: Boolean, default: false },
    },
    draft: { type: Schema.Types.Mixed, required: true },
    draftRevision: { type: Number, default: 0 },
    liveVersion: { type: Number, default: null },
    secrets: { type: [{ _id: false, name: String, valueEnc: String, hint: String }], default: [] },
  },
  { timestamps: true, minimize: false },
);
// Bots list: find({ ownerId }).sort({ updatedAt: -1 }).
BotSchema.index({ ownerId: 1, updatedAt: -1 });
// Runtime: findOne({ ownerId, status: "live", "channels.<c>": true }) + publish channel-clash check.
BotSchema.index({ ownerId: 1, status: 1 });

export interface IBotVersion {
  botId: mongoose.Types.ObjectId;
  version: number;
  definition: BotDefinition;
  note: string;
  publishedBy: mongoose.Types.ObjectId;
  publishedAt: Date;
}
const BotVersionSchema = new Schema<IBotVersion>(
  {
    botId: { type: Schema.Types.ObjectId, ref: 'Bot', required: true },
    version: { type: Number, required: true },
    definition: { type: Schema.Types.Mixed, required: true },
    note: { type: String, default: '', maxlength: 200 },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    publishedAt: { type: Date, default: Date.now },
  },
  { minimize: false },
);
BotVersionSchema.index({ botId: 1, version: -1 }, { unique: true });

export const SESSION_STATUSES = ['active', 'completed', 'handoff', 'dropped'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface IBotSession {
  botId: mongoose.Types.ObjectId;
  version: number;
  conversationKey: string;
  triggerId: string;
  startFlowId: string;
  flowId: string | null;
  nodeId: string | null;
  /** Last node executed — the drop-off point if the run never finishes. */
  lastNodeId: string | null;
  lastFlowId: string | null;
  awaiting: boolean;
  retries: number;
  vars: Record<string, string>;
  status: SessionStatus;
  replies: number;
  misses: number;
  lastFallback: number | null;
  expiresAt: Date;
  purgeAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
const BotSessionSchema = new Schema<IBotSession>(
  {
    botId: { type: Schema.Types.ObjectId, ref: 'Bot', required: true },
    version: { type: Number, required: true },
    conversationKey: { type: String, required: true },
    triggerId: { type: String, default: '' },
    startFlowId: { type: String, default: '' },
    flowId: { type: String, default: null },
    nodeId: { type: String, default: null },
    lastNodeId: { type: String, default: null },
    lastFlowId: { type: String, default: null },
    awaiting: { type: Boolean, default: false },
    retries: { type: Number, default: 0 },
    vars: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: SESSION_STATUSES, default: 'active' },
    replies: { type: Number, default: 0 },
    misses: { type: Number, default: 0 },
    lastFallback: { type: Number, default: null },
    expiresAt: { type: Date, required: true },
    purgeAt: { type: Date, required: true },
  },
  { timestamps: true, minimize: false },
);
// Runtime: latest run of a conversation — findOne({ botId, conversationKey }).sort({ createdAt: -1 }); also "stop bot" updateMany by status.
BotSessionSchema.index({ botId: 1, conversationKey: 1, createdAt: -1 });
// Analytics: aggregations over { botId, createdAt >= since }.
BotSessionSchema.index({ botId: 1, createdAt: -1 });
// Retention: runs are kept 90 days.
BotSessionSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

interface IBotInbox { _id: string; createdAt: Date }
const BotInboxSchema = new Schema<IBotInbox>({ _id: { type: String }, createdAt: { type: Date, default: Date.now } });
// Idempotency keys `${botId}:${messageId}` expire after a day.
BotInboxSchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 3600 });

export const Bot = mongoose.model<IBot>('Bot', BotSchema);
export const BotVersion = mongoose.model<IBotVersion>('BotVersion', BotVersionSchema);
export const BotSession = mongoose.model<IBotSession>('BotSession', BotSessionSchema);
export const BotInbox = mongoose.model<IBotInbox>('BotInbox', BotInboxSchema);

/** Cross-node per-conversation lease (runtime turn serialization). `_id` = conversationId. */
interface IBotLock { _id: string; holder: string; expiresAt: Date }
const BotLockSchema = new Schema<IBotLock>({ _id: { type: String }, holder: String, expiresAt: Date });
// Cleanup of abandoned leases (the runtime also treats expiresAt < now as free).
BotLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 });

/** Messages no trigger matched — powers "add an answer" insights. Bulk-inserted off the reply path. */
export interface IBotUnmatched { botId: mongoose.Types.ObjectId; text: string; conversationKey: string; createdAt: Date }
const BotUnmatchedSchema = new Schema<IBotUnmatched>({
  botId: { type: Schema.Types.ObjectId, required: true },
  text: { type: String, required: true },
  conversationKey: String,
  createdAt: { type: Date, default: Date.now },
});
// Insights: aggregate { botId, createdAt >= since } grouped by text.
BotUnmatchedSchema.index({ botId: 1, createdAt: -1 });
BotUnmatchedSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 });

export const BotLock = mongoose.model<IBotLock>('BotLock', BotLockSchema);
export const BotUnmatched = mongoose.model<IBotUnmatched>('BotUnmatched', BotUnmatchedSchema);

/**
 * Which bot serves a conversation, and who is in control of it right now.
 * `_id` = conversationId. A bot ONLY replies in conversations bound here.
 *   scope 'dedicated' — a user↔bot conversation (widget / API / signed link, or bound by the owner): bot answers every message
 *   scope 'member'    — a group the bot was added to: bot answers only when @mentioned, to its own prompts, or on triggers
 *   control           — 'bot' | 'waiting' (asked for a person) | 'live' (agent assigned); the bot is silent unless 'bot'
 */
export const BINDING_SCOPES = ['dedicated', 'member'] as const;
export const CONTROL_MODES = ['bot', 'waiting', 'live'] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];
export interface IBotBinding {
  _id: string;
  botId: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  /** End user of a "Chat with <bot>" conversation (null for bound existing chats). */
  userId?: mongoose.Types.ObjectId | null;
  scope: (typeof BINDING_SCOPES)[number];
  control: ControlMode;
  assignedTo: { userId: string; name: string; avatarUrl: string } | null;
  requestedAt: Date | null;
  since: Date;
  /** "You're in the queue" was already sent for the current wait. */
  queueNoticeSent: boolean;
  /** The "still waiting — leave a message or go back to the bot?" offer was sent. */
  timeoutOffered: boolean;
  ticketId: string | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}
const BotBindingSchema = new Schema<IBotBinding>(
  {
    _id: { type: String },
    botId: { type: Schema.Types.ObjectId, ref: 'Bot', required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    scope: { type: String, enum: BINDING_SCOPES, default: 'dedicated' },
    control: { type: String, enum: CONTROL_MODES, default: 'bot' },
    assignedTo: { type: Schema.Types.Mixed, default: null }, // { userId, name, avatarUrl }
    requestedAt: { type: Date, default: null },
    since: { type: Date, default: Date.now },
    queueNoticeSent: { type: Boolean, default: false },
    timeoutOffered: { type: Boolean, default: false },
    ticketId: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
// Staff queue: find({ ownerId, control: 'waiting' | 'live' }).sort({ requestedAt: 1 }).
BotBindingSchema.index({ ownerId: 1, control: 1, requestedAt: 1 });
// Staff with support.manage across owners: find({ control }).sort({ requestedAt: 1 }).
BotBindingSchema.index({ control: 1, requestedAt: 1 });
// Bot settings: list a bot's connected conversations; delete with the bot.
BotBindingSchema.index({ botId: 1, createdAt: -1 });
// "Chat with <bot>": findOne({ botId, userId, scope: 'dedicated' }) — idempotent start.
BotBindingSchema.index({ botId: 1, userId: 1 }, { partialFilterExpression: { userId: { $type: 'objectId' } } });
export const BotBinding = mongoose.model<IBotBinding>('BotBinding', BotBindingSchema);
