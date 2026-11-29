// ─────────────────────────────────────────────────────────────────────────────
// Chat domain models
//
// Three collections power the general-purpose chat system:
//
//   1. Conversation    — a container for messages (direct, group, or system)
//   2. ChatMessage     — individual messages within a conversation (1:N)
//   3. ChatReadCursor  — per-(user, conversation) "last read" pointer
//
// Conversation types:
//   - direct  : 1-on-1 between two users. Exactly 2 participants.
//   - group   : multi-user chat. 2+ participants, has a title.
//   - system  : one-way notifications (OTP, booking confirmations, etc.)
//               No reply allowed; system is the "sender". Single recipient.
//
// Design mirrors the issue chat system (cursor-based reads, composite-cursor
// pagination) but is decoupled so the two can evolve independently.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose, { Schema } from 'mongoose';

// ─── Conversation ────────────────────────────────────────────────────────────

/**
 * Conversation type.
 *
 *   direct  — 1-on-1 between two real users
 *   group   — multi-user chat with a title + public slug
 *   system  — one-way platform notifications (OTP, booking confirmations, …)
 *   bot     — a user's dedicated thread with a chatbot: the user is the only
 *             participant; the bot (BotBinding) is the other side. Agents join
 *             on take-over.
 *   api     — programmatic channel driven by a user's API key. Hidden from
 *             the regular conversation list; surfaced on its own management
 *             screen.
 */
export type ConversationType = 'direct' | 'group' | 'system' | 'api' | 'bot';

export interface IConversation {
  type:          ConversationType;
  title?:        string;            // group name (group/system only)
  avatarUrl?:    string;            // group avatar
  createdBy?:    mongoose.Types.ObjectId;
  /**
   * Human-friendly unique identifier for public sharing (similar to a slug).
   * When set, the conversation is resolvable at `/chat/g/:publicName`. Only
   * meaningful for group conversations; direct/system conversations never
   * expose one.
   */
  publicName?:       string;
  externalUser?: {
    name:  string;
    email: string;
    /**
     * Dedup key for find-or-create: the caller's opaque `externalId` when it
     * sends one, otherwise the lower-cased email. With an externalId, knowing
     * a visitor's email is not enough to reach their conversation.
     */
    key?: string;
    /**
     * Stable guest identity (see `deriveGuestId`). Set lazily on the first
     * signed-link request. Keys the guest's read cursor, longtext uploads and
     * message ownership — `name` is display-only.
     */
    guestId?: string;
  };
  /**
   * Guest link generation. Part of every guest-link signature; bump it to
   * revoke all outstanding links.
   */
  linkVersion?: number;
  /** Group chat price tier fixed for one IST calendar month ('YYYY-MM'); see services/chatPricing.ts. */
  priceTierLock?: { tier: string; period: string };
  /**
   * Denormalized member count. Authoritative source is the
   * `ConversationParticipant` collection; this field is kept in sync on every
   * membership mutation via `conversationParticipants.service.ts`, so hot
   * read paths (read-consensus, receipts) can avoid an extra round-trip.
   */
  participantCount:  number;
  lastMessageId?:    mongoose.Types.ObjectId;
  lastMessageAt?:    Date;
  lastMessageText?:  string;        // preview snippet
  lastMessageSender?: string;       // sender name for preview
  messageCount:  number;
  isActive:      boolean;           // soft-close for system conversations
  /** Group-only settings. Absent on legacy docs → defaults apply. */
  settings?: {
    /** Announcement group: only owner/admins may post. */
    onlyAdminsCanPost?: boolean;
    /** Per-group cap; effective cap = min(this, env CHAT_MAX_GROUP_MEMBERS). */
    maxMembers?: number;
  };
  createdAt:     Date;
  updatedAt:     Date;
}

export type ConversationDoc = mongoose.HydratedDocument<IConversation>;

const ConversationSchema = new Schema<IConversation>(
  {
    type: {
      type:     String,
      enum:     ['direct', 'group', 'system', 'api', 'bot'], // bot = a user's dedicated thread with a chatbot (modules/chatbot)
      required: true,
    },
    title:     { type: String, trim: true },
    avatarUrl: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },

    publicName: {
      type:      String,
      trim:      true,
      lowercase: true,
      required:  true, // every conversation carries a slug (auto-generated for direct/system)
    },
    externalUser: {
      _id:   false,
      name:  { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true },
      key:   { type: String },
      guestId: { type: String },
    },
    linkVersion: { type: Number, default: 0, min: 0 },
    priceTierLock: { _id: false, tier: String, period: String },
    participantCount: { type: Number, default: 0, min: 0 },

    // Denormalized last-message fields for fast list rendering.
    lastMessageId:     { type: Schema.Types.ObjectId, ref: 'ChatMessage' },
    lastMessageAt:     { type: Date },
    lastMessageText:   { type: String },
    lastMessageSender: { type: String },

    messageCount: { type: Number, default: 0 },
    isActive:     { type: Boolean, default: true },
    settings: {
      _id: false,
      onlyAdminsCanPost: { type: Boolean, default: false },
      maxMembers:        { type: Number, min: 2 },
    },
  },
  { timestamps: true },
);

// Sort my conversation list by last activity (after joining to membership).
ConversationSchema.index({ lastMessageAt: -1 });
// Unique public identifier. `publicName` is required on every conversation
// (user-chosen for groups, auto-generated for direct/system/api), so every
// new document occupies the namespace. The partial filter only exists so
// legacy documents created before the field was required (no publicName)
// don't collide with each other on a missing value.
ConversationSchema.index(
  { publicName: 1 },
  { unique: true, partialFilterExpression: { publicName: { $type: 'string' } } },
);
// For system-conversation dedup (one bucket per recipient + title). The
// per-recipient gate happens application-side via ConversationParticipant.
ConversationSchema.index({ type: 1, title: 1 });
// API-driven conversation dedup: one conversation per owner + key
// (the caller's externalId, or the email when none is sent).
ConversationSchema.index(
  { type: 1, createdBy: 1, 'externalUser.key': 1 },
  { unique: true, partialFilterExpression: { type: 'api' } },
);
// Owner looking up a visitor's chats by email (several when externalIds are used).
ConversationSchema.index({ type: 1, createdBy: 1, 'externalUser.email': 1 });

// ─── ChatMessage ─────────────────────────────────────────────────────────────

export type ChatContentType =
  | 'text'
  | 'emoji'
  | 'contact'
  | 'location'
  | 'image'
  | 'file'
  | 'system'
  | 'date'
  | 'event'
  | 'longtext'
  | 'chatbot_template'
  | 'bot';

export interface ChatContactPayload {
  name?:        string;
  phone:        string;
  countryCode:  string;
}

export interface ChatLocationPayload {
  lat:    number;
  lng:    number;
  label?: string;
}

export interface ChatDatePayload {
  iso:    string;
  label?: string;
}

export interface ChatEventPayload {
  title:        string;
  startsAt:     string;
  endsAt?:      string;
  location?:    string;
  description?: string;
}

export interface IChatMessage {
  conversationId: mongoose.Types.ObjectId;
  senderId?:      mongoose.Types.ObjectId;  // null for system messages
  senderName:     string;
  /** Signed-link guest sender (conversation.externalUser.guestId); unset otherwise. */
  senderGuestId?: string;
  senderAvatarUrl?: string;
  contentType:    ChatContentType;
  text:           string;
  attachments:    string[];
  emoji?:         string;
  contact?:       ChatContactPayload;
  location?:      ChatLocationPayload;
  date?:          ChatDatePayload;
  event?:         ChatEventPayload;
  /** longtext: pointer to the first chunk (index 0). */
  startChunkId?:  mongoose.Types.ObjectId;
  /** longtext: pointer to the last chunk (so the client knows when to stop). */
  endChunkId?:    mongoose.Types.ObjectId;
  /** longtext: total length of preview + all chunks (chars). */
  fullLength?:    number;
  replyTo?: {
    messageId:  mongoose.Types.ObjectId;
    senderName: string;
    text:       string;
  };
  isSystem:  boolean;                       // true for auto-generated messages
  forwarded?:     boolean;
  forwardCount?:  number;
  forwardedFromMessageId?: mongoose.Types.ObjectId;
  chatbotTemplate?: ChatbotTemplatePayload;
  bot?: import('../../chatbot/bot.contract.js').BotPayload;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatbotTemplateHeaderPayload {
  type: string;
  key: string;
  value: string;
  order: number;
}

export interface ChatbotTemplateSectionPayload {
  key: string;
  value: string;
  order: number;
}

export interface ChatbotTemplatePayload {
  templateId:     mongoose.Types.ObjectId;
  name:           string;
  headers:        ChatbotTemplateHeaderPayload[];
  bodies:         ChatbotTemplateSectionPayload[];
  footers:        ChatbotTemplateSectionPayload[];
}

export type ChatMessageDoc = mongoose.HydratedDocument<IChatMessage>;

const ChatMessageSchema = new Schema<IChatMessage>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    senderId:       { type: Schema.Types.ObjectId, ref: 'User' },
    senderName:     { type: String, required: true },
    senderGuestId:  { type: String },
    senderAvatarUrl: { type: String },
    contentType: {
      type:    String,
      enum:    ['text', 'emoji', 'contact', 'location', 'image', 'file', 'system', 'date', 'event', 'longtext', 'chatbot_template', 'bot'],
      default: 'text',
    },
    // `text` stays required so any code path that reads `.text` for preview
    // gets a sensible fallback. For non-text types we synthesize one server-side.
    text:           { type: String, required: true },
    attachments:    [{ type: String }],
    // Chatbot v2 reply payload (contentType 'bot') — contract: modules/chatbot/bot.contract.ts
    bot:            { type: Schema.Types.Mixed, default: undefined },
    chatbotTemplate: {
      _id:        false,
      templateId: { type: Schema.Types.ObjectId },
      name:       { type: String },
      headers:    [{
        _id:   false,
        type:  { type: String },
        key:   { type: String },
        value: { type: String },
        order: { type: Number },
      }],
      bodies:     [{
        _id:   false,
        key:   { type: String },
        value: { type: String },
        order: { type: Number },
      }],
      footers:    [{
        _id:   false,
        key:   { type: String },
        value: { type: String },
        order: { type: Number },
      }],
    },

    emoji: {
      type: String,
      validate: {
        validator(this: ChatMessageDoc, v: string | undefined) {
          if (this.contentType !== 'emoji') return v === undefined || v === null || v === '';
          if (typeof v !== 'string' || v.length === 0) return false;
          // Count USER-PERCEIVED characters (graphemes), not UTF-16 code units.
          // A family emoji like 👨‍👩‍👧‍👦 is 1 grapheme but 11 code units (4
          // emoji × 2 surrogate pairs + 3 ZWJ joiners), so a plain `.length`
          // check would wrongly reject it.
          try {
            const Seg = (Intl as unknown as {
              Segmenter?: new (locale?: string, opts?: { granularity: string }) => {
                segment: (s: string) => Iterable<{ segment: string }>;
              };
            }).Segmenter;
            if (!Seg) return v.length <= 64; // fallback: byte-length sanity cap
            const seg = new Seg('en', { granularity: 'grapheme' });
            let graphemes = 0;
            for (const _ of seg.segment(v)) {
              graphemes += 1;
              if (graphemes > 8) return false;
            }
            return graphemes >= 1 && graphemes <= 8;
          } catch {
            return v.length <= 64;
          }
        },
        message: 'emoji must be 1–8 graphemes when contentType is emoji',
      },
    },

    contact: {
      _id:         false,
      name:        { type: String, trim: true },
      phone:       { type: String, trim: true },
      countryCode: { type: String, trim: true },
    },

    location: {
      _id:   false,
      lat:   { type: Number },
      lng:   { type: Number },
      label: { type: String, trim: true },
    },

    date: {
      _id:   false,
      iso:   { type: String, trim: true },
      label: { type: String, trim: true },
    },

    event: {
      _id:         false,
      title:       { type: String, trim: true },
      startsAt:    { type: String, trim: true },
      endsAt:      { type: String, trim: true },
      location:    { type: String, trim: true },
      description: { type: String, trim: true },
    },

    startChunkId: { type: Schema.Types.ObjectId, ref: 'MessageChunk' },
    endChunkId:   { type: Schema.Types.ObjectId, ref: 'MessageChunk' },
    fullLength:   { type: Number, min: 0 },

    replyTo: {
      messageId:  { type: Schema.Types.ObjectId, ref: 'ChatMessage' },
      senderName: { type: String },
      text:       { type: String },
    },
    isSystem: { type: Boolean, default: false },
    // Forwarding: recipients see only `forwarded` / `forwardCount` — never the
    // source conversation or original sender. The source id is kept for abuse
    // tracing only and is excluded from every query unless explicitly selected.
    forwarded:              { type: Boolean, default: false },
    forwardCount:           { type: Number, default: 0, min: 0 },
    forwardedFromMessageId: { type: Schema.Types.ObjectId, ref: 'ChatMessage', select: false },
  },
  {
    timestamps: true,
    // Never ship the forwarding trace to clients (REST toObject / socket payloads).
    toObject: { transform: (_doc, ret: Record<string, unknown>) => { delete ret.forwardedFromMessageId; return ret; } },
    toJSON:   { transform: (_doc, ret: Record<string, unknown>) => { delete ret.forwardedFromMessageId; return ret; } },
  },
);

// ── Conditional document-level validation ──────────────────────────────────
// Centralizes the cross-field rules so the schema enforces the taxonomy and
// the controllers can rely on it (defense-in-depth — they also validate
// upfront to produce the precise `reason` codes documented in the API).
//
// Mongoose auto-materializes nested schema paths as empty objects (so a doc
// with no contact still has `doc.contact = {}`). We therefore check for
// MEANINGFUL content on the subdoc, not mere truthiness, and strip empty
// subdocs before save so they don't linger in the database.
//
// Mongoose 9 removed the `next` callback from `pre('validate')` — hooks now
// signal failure by throwing and success by returning normally.
const hasContactPayload = (c: ChatMessageDoc['contact']): boolean =>
  !!c && !!(c.phone || c.countryCode || c.name);

const hasLocationPayload = (l: ChatMessageDoc['location']): boolean =>
  !!l && (typeof l.lat === 'number' || typeof l.lng === 'number' || !!l.label);

const hasDatePayload = (d: ChatMessageDoc['date']): boolean =>
  !!d && (!!d.iso || !!d.label);

const hasEventPayload = (e: ChatMessageDoc['event']): boolean =>
  !!e && (!!e.title || !!e.startsAt || !!e.endsAt || !!e.location || !!e.description);

ChatMessageSchema.pre('validate', function chatContentTypeValidator(this: ChatMessageDoc) {
  const doc = this;

  if (doc.contentType === 'contact') {
    const c = doc.contact;
    if (!c || typeof c.phone !== 'string' || c.phone.length < 3 || c.phone.length > 20) {
      throw new Error('contact.phone must be a 3-20 char string');
    }
    if (typeof c.countryCode !== 'string' || !/^\+\d{1,4}$/.test(c.countryCode)) {
      throw new Error('contact.countryCode must match +<1-4 digits>');
    }
  } else if (hasContactPayload(doc.contact)) {
    throw new Error('contact payload not allowed for this contentType');
  } else if (doc.contact) {
    // Empty subdoc — drop it so we don't persist noise.
    doc.set('contact', undefined);
  }

  if (doc.contentType === 'location') {
    const l = doc.location;
    if (!l || typeof l.lat !== 'number' || l.lat < -90 || l.lat > 90) {
      throw new Error('location.lat must be a number in [-90, 90]');
    }
    if (typeof l.lng !== 'number' || l.lng < -180 || l.lng > 180) {
      throw new Error('location.lng must be a number in [-180, 180]');
    }
  } else if (hasLocationPayload(doc.location)) {
    throw new Error('location payload not allowed for this contentType');
  } else if (doc.location) {
    doc.set('location', undefined);
  }

  if (doc.contentType === 'date') {
    const d = doc.date;
    if (!d || typeof d.iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.iso)) {
      throw new Error('date.iso must match YYYY-MM-DD');
    }
  } else if (hasDatePayload(doc.date)) {
    throw new Error('date payload not allowed for this contentType');
  } else if (doc.date) {
    doc.set('date', undefined);
  }

  if (doc.contentType === 'longtext') {
    if (typeof doc.text !== 'string' || doc.text.length < 1 || doc.text.length > 1000) {
      throw new Error('longtext preview (text) must be 1..1000 chars');
    }
    if (typeof doc.fullLength !== 'number' || doc.fullLength <= 1000) {
      throw new Error('longtext fullLength must be > 1000');
    }
    // startChunkId / endChunkId are stamped AFTER initial save (two-phase
    // complete), so we don't require them here — their presence is validated
    // application-side once the chunks are linked.
  } else {
    if (doc.startChunkId || doc.endChunkId || typeof doc.fullLength === 'number') {
      // Drop silently — same pattern as contact/location subdocs above.
      doc.set('startChunkId', undefined);
      doc.set('endChunkId',   undefined);
      doc.set('fullLength',   undefined);
    }
  }

  if (doc.contentType === 'event') {
    const e = doc.event;
    if (!e || typeof e.title !== 'string' || !e.title.trim()) {
      throw new Error('event.title is required');
    }
    if (typeof e.startsAt !== 'string' || Number.isNaN(Date.parse(e.startsAt))) {
      throw new Error('event.startsAt must be an ISO datetime');
    }
  } else if (hasEventPayload(doc.event)) {
    throw new Error('event payload not allowed for this contentType');
  } else if (doc.event) {
    doc.set('event', undefined);
  }

  if (doc.contentType === 'chatbot_template') {
    if (!doc.chatbotTemplate) {
      throw new Error('chatbotTemplate payload is required when contentType is chatbot_template');
    }
  } else if (doc.chatbotTemplate) {
    doc.set('chatbotTemplate', undefined);
  }

});

// Composite cursor pagination — loadOlder (default)
ChatMessageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 });
// Composite cursor pagination — loadNewer
ChatMessageSchema.index({ conversationId: 1, createdAt: 1, _id: 1 });
// Guest-link rate limits: one guest's recent messages in a conversation.
ChatMessageSchema.index({ conversationId: 1, senderGuestId: 1, createdAt: -1 }, { partialFilterExpression: { senderGuestId: { $type: 'string' } } });

// ─── ConversationParticipant ────────────────────────────────────────────────
//
// One document per (conversationId, userId) — the ONLY source of truth for
// membership. The legacy embedded `Conversation.participants` array is no
// longer read or written (the migration unsets it). Large groups (thousands
// of members) are paginated straight off this collection.
//
//   role       owner | admin | member. One owner per group; for direct /
//              system / api conversations the creator is 'owner'.
//   roleRank   numeric mirror of role (0 owner, 1 admin, 2 member) so the
//              "owner, admins, then join order" roster is an index-backed sort
//              rather than an in-memory $addFields sort over every member.
//   searchKeys lowercase [name, username] snapshot taken at join time →
//              anchored-prefix member search is a bounded IXSCAN on
//              { conversationId, searchKeys }. Rows without it (legacy) are
//              still listed, just not matched by search until backfilled.
//   mutedUntil per-member mute. Clients suppress notifications while
//              `mutedUntil > now`; null = not muted.

export type ParticipantRole = 'owner' | 'admin' | 'member';

export const ROLE_RANK: Record<ParticipantRole, number> = { owner: 0, admin: 1, member: 2 };

export interface IConversationParticipant {
  conversationId: mongoose.Types.ObjectId;
  userId:         mongoose.Types.ObjectId;
  role:           ParticipantRole;
  roleRank:       number;
  searchKeys?:    string[];
  mutedUntil?:    Date | null;
  addedBy?:       mongoose.Types.ObjectId;
  joinedAt:       Date;
}

export type ConversationParticipantDoc = mongoose.HydratedDocument<IConversationParticipant>;

const ConversationParticipantSchema = new Schema<IConversationParticipant>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    userId:         { type: Schema.Types.ObjectId, ref: 'User',         required: true },
    role:           { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
    roleRank:       { type: Number, default: ROLE_RANK.member },
    searchKeys:     { type: [String], default: undefined },
    mutedUntil:     { type: Date, default: null },
    addedBy:        { type: Schema.Types.ObjectId, ref: 'User' },
    joinedAt:       { type: Date,   default: Date.now },
  },
  { timestamps: false },
);

// Membership gate + idempotent upserts.
ConversationParticipantSchema.index({ conversationId: 1, userId: 1 }, { unique: true });
// Roster page (owner → admins → members, join order, _id tiebreak). Also
// serves the "oldest admin / oldest member" lookup for owner transfer.
ConversationParticipantSchema.index({ conversationId: 1, roleRank: 1, joinedAt: 1, _id: 1 });
// Anchored-prefix member search (multikey).
ConversationParticipantSchema.index({ conversationId: 1, searchKeys: 1 });
// Message info / tick eligibility: members who joined before a message (range on joinedAt).
ConversationParticipantSchema.index({ conversationId: 1, joinedAt: 1, _id: 1 });
// "My conversations" (list, unread counts, socket list-room joins).
ConversationParticipantSchema.index({ userId: 1 });

// ─── ChatReadCursor ──────────────────────────────────────────────────────────
//
// One row per (conversation, reader). A reader is either a registered user
// (`userId` set) or a signed-URL guest (`externalUserName` set) — never both.
//
// `lastReadAt` is the only field the UI actually cares about; own-message
// delivery status is derived by comparing it to the message's `createdAt`.
// The optional `lastReadMessageId` is retained to power the "unread messages"
// divider anchor.

export interface IChatReadCursor {
  userId?:           mongoose.Types.ObjectId; // unset for external guests
  externalUserName?: string;                // guest display name (legacy key)
  /** Signed-link guest identity; the key for guest cursors going forward. */
  guestId?:          string;
  conversationId:    mongoose.Types.ObjectId;
  lastReadMessageId?: mongoose.Types.ObjectId;
  lastReadAt:        Date;
}

export type ChatReadCursorDoc = mongoose.HydratedDocument<IChatReadCursor>;

const ChatReadCursorSchema = new Schema<IChatReadCursor>(
  {
    userId:            { type: Schema.Types.ObjectId, ref: 'User' },
    externalUserName:  { type: String, trim: true },
    guestId:           { type: String },
    conversationId:    { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    lastReadMessageId: { type: Schema.Types.ObjectId, ref: 'ChatMessage' },
    lastReadAt:        { type: Date, default: Date.now, required: true },
  },
  { timestamps: false },
);

// Read state is cursor-only (the per-message MessageRead collection is gone):
//   • my unread      = messages in conv with createdAt > my lastReadAt
//   • 'read' tick    = some OTHER reader's lastReadAt >= message.createdAt
//   • seen-by count  = cursors in conv with lastReadAt >= message.createdAt
// { conversationId, lastReadAt } makes the last two bounded index scans.
// Cursors stay in this collection (not on the participant doc) because
// signed-URL guests (externalUserName) have cursors but no membership row.
ChatReadCursorSchema.index({ conversationId: 1, lastReadAt: -1 });

// Partial unique indexes — one cursor per (conversation, reader).
ChatReadCursorSchema.index(
  { conversationId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $exists: true } } },
);
ChatReadCursorSchema.index(
  { conversationId: 1, externalUserName: 1 },
  { unique: true, partialFilterExpression: { externalUserName: { $exists: true } } },
);
ChatReadCursorSchema.index(
  { conversationId: 1, guestId: 1 },
  { unique: true, partialFilterExpression: { guestId: { $exists: true } } },
);

// ─── Model exports ───────────────────────────────────────────────────────────

export const Conversation  = mongoose.model<IConversation>('Conversation', ConversationSchema);
export const ChatMessage   = mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema);
export const ChatReadCursor = mongoose.model<IChatReadCursor>('ChatReadCursor', ChatReadCursorSchema);
export const ConversationParticipant = mongoose.model<IConversationParticipant>(
  'ConversationParticipant',
  ConversationParticipantSchema,
);
