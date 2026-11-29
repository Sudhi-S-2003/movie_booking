// ─────────────────────────────────────────────────────────────────────────────
// Support / issue domain models
//
// Three collections power the support feature:
//
//   1. Issue            — the ticket itself (one per support thread)
//   2. IssueMessage     — chat messages within a ticket (1:N)
//   3. IssueReadCursor  — per-(user, issue) "last read" pointer; the SINGLE
//                         source of truth for read state. From it we derive
//                         unread counts, per-message tick state, and the
//                         Slack-style "jump to where you left off" anchor.
//
// Read state is intentionally pointer-based, not row-per-message, because
// reads are inherently monotonic — knowing the high-water mark is enough
// to answer every question we'd otherwise need a receipts table for.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose, { Schema } from 'mongoose';

// ─── Issue ───────────────────────────────────────────────────────────────────

export interface IIssue {
  userId?: mongoose.Types.ObjectId;
  isGuest: boolean;
  guestInfo?: {
    name:  string;
    email: string;
  };
  role:        'User' | 'TheatreOwner' | 'Guest';
  category:    string;
  title:       string;
  description: string;
  status:      'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  /** Guest tickets: the guest's read position (guests have no IssueReadCursor row). */
  guestLastReadAt?: Date | null;
  guestLastReadMessageId?: mongoose.Types.ObjectId | null;
  priority:    'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  metadata?: {
    linkedTheatreId?: mongoose.Types.ObjectId;
    linkedMovieId?:   mongoose.Types.ObjectId;
    url?:             string;
    browser?:         string;
    timestamp?:       Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

export type IssueDoc = mongoose.HydratedDocument<IIssue>;

const IssueSchema = new Schema<IIssue>(
  {
    userId:  { type: Schema.Types.ObjectId, ref: 'User' },
    isGuest: { type: Boolean, default: false },
    guestInfo: {
      name:  { type: String },
      email: { type: String },
    },
    role:        { type: String, enum: ['User', 'TheatreOwner', 'Guest'], required: true },
    category:    { type: String, required: true },
    title:       { type: String, required: true },
    description: { type: String, required: true },
    status:      { type: String, enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'], default: 'OPEN' },
    guestLastReadAt:        { type: Date, default: null },
    guestLastReadMessageId: { type: Schema.Types.ObjectId, ref: 'IssueMessage', default: null },
    priority:    { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
    metadata: {
      linkedTheatreId: { type: Schema.Types.ObjectId, ref: 'Theatre' },
      linkedMovieId:   { type: Schema.Types.ObjectId, ref: 'Movie' },
      url:             { type: String },
      browser:         { type: String },
      timestamp:       { type: Date, default: Date.now },
    },
  },
  { timestamps: true },
);

IssueSchema.index({ userId: 1, status: 1 });
// user ticket list: { userId } sorted by updatedAt desc
IssueSchema.index({ userId: 1, updatedAt: -1 });
IssueSchema.index({ updatedAt: -1 }); // admin listing sort
// Staff queue filters (status / priority chips), newest activity first.
IssueSchema.index({ status: 1, updatedAt: -1 });
IssueSchema.index({ priority: 1, status: 1, updatedAt: -1 });

// ─── IssueMessage ────────────────────────────────────────────────────────────

export interface IIssueMessage {
  issueId:    mongoose.Types.ObjectId;
  senderId?:  mongoose.Types.ObjectId;
  senderName: string;
  /** 'System' = automatic status notes (e.g. reopened by a customer reply). */
  senderRole: 'User' | 'TheatreOwner' | 'Admin' | 'Guest' | 'System';
  text:       string;
  attachments: string[];
  replyTo?: {
    messageId:  mongoose.Types.ObjectId;
    senderName: string;
    text:       string;
  };
  createdAt: Date;
  updatedAt: Date;
}

export type IssueMessageDoc = mongoose.HydratedDocument<IIssueMessage>;

const IssueMessageSchema = new Schema<IIssueMessage>(
  {
    issueId:     { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    senderId:    { type: Schema.Types.ObjectId, ref: 'User' },
    senderName:  { type: String, required: true },
    senderRole:  { type: String, enum: ['User', 'TheatreOwner', 'Admin', 'Guest', 'System'], required: true },
    text:        { type: String, required: true },
    attachments: [{ type: String }],
    replyTo: {
      messageId:  { type: Schema.Types.ObjectId, ref: 'IssueMessage' },
      senderName: { type: String },
      text:       { type: String },
    },
  },
  { timestamps: true },
);

/**
 * Compound index for composite-cursor pagination.
 *
 * The cursor encodes both `createdAt` and `_id` so messages with identical
 * timestamps still order deterministically. Query shape:
 *
 *   WHERE issueId = :id
 *     AND ( createdAt < :ts OR (createdAt = :ts AND _id < :lastId) )
 *   ORDER BY createdAt DESC, _id DESC
 */
IssueMessageSchema.index({ issueId: 1, createdAt: -1, _id: -1 });
// Ascending index for loadNewer queries
IssueMessageSchema.index({ issueId: 1, createdAt: 1, _id: 1 });

// ─── IssueReadCursor ─────────────────────────────────────────────────────────

export interface IIssueReadCursor {
  userId:            mongoose.Types.ObjectId;
  issueId:           mongoose.Types.ObjectId;
  lastReadMessageId: mongoose.Types.ObjectId;
  lastReadAt:        Date;
}

export type IssueReadCursorDoc = mongoose.HydratedDocument<IIssueReadCursor>;

const IssueReadCursorSchema = new Schema<IIssueReadCursor>(
  {
    userId:            { type: Schema.Types.ObjectId, ref: 'User',         required: true },
    issueId:           { type: Schema.Types.ObjectId, ref: 'Issue',        required: true },
    lastReadMessageId: { type: Schema.Types.ObjectId, ref: 'IssueMessage', required: true },
    lastReadAt:        { type: Date, default: Date.now },
  },
  { timestamps: false },
);

// One cursor per (user, issue) — upserts are idempotent
IssueReadCursorSchema.index({ userId: 1, issueId: 1 }, { unique: true });

// ─── Model exports ───────────────────────────────────────────────────────────

export const Issue           = mongoose.model<IIssue>('Issue', IssueSchema);
export const IssueMessage    = mongoose.model<IIssueMessage>('IssueMessage', IssueMessageSchema);
export const IssueReadCursor = mongoose.model<IIssueReadCursor>('IssueReadCursor', IssueReadCursorSchema);
