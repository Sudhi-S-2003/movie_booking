// ─────────────────────────────────────────────────────────────────────────────
// MessageChunk
//
// Backing store for the `longtext` chat message type. A single `ChatMessage`
// whose preview slice is persisted on `text` points at a linked list of
// MessageChunks (0-based `index`, `nextChunkId` pointer). Each chunk stores up
// to 10_000 characters. The client lazy-loads chunks on demand when the user
// expands a long message.
//
// Uploads are two-phase: callers first stream chunks tagged with an ephemeral
// `uploadId`, then issue a `complete` which stamps `messageId` onto every
// chunk and clears `uploadId`. Orphans (partially-uploaded chunks that never
// completed) are garbage-collected by the TTL index below.
// ─────────────────────────────────────────────────────────────────────────────

import mongoose, { Schema } from 'mongoose';
import { CHAT_MAX_CHARS } from '../../billing/chatUnits.js';

export const LONGTEXT_PREVIEW_LIMIT = 1000;
/**
 * Characters per chunk: 1,00,000. Worst case (4-byte characters with JSON
 * escaping) is ~400–600 KB per request, under the 2 MB body limit and far
 * under the 16 MB document limit.
 */
export const LONGTEXT_CHUNK_LIMIT   = 100_000;
/**
 * Maximum chunks per longtext upload, derived from the message cap
 * (CHAT_MAX_CHARS, enforced on completion): enough chunks for the longest
 * allowed message and no more, so a client can't stream unbounded volume into
 * one upload. With a 1-lakh cap and 1-lakh chunks this is 1.
 */
export const LONGTEXT_MAX_CHUNKS   = Math.max(1, Math.ceil((CHAT_MAX_CHARS - LONGTEXT_PREVIEW_LIMIT) / LONGTEXT_CHUNK_LIMIT));

export interface IMessageChunk {
  /** Present once the chunk belongs to a completed message. */
  messageId?:   mongoose.Types.ObjectId;
  /** Ephemeral grouping during the upload phase. Cleared on complete. */
  uploadId?:    string;
  /** Order within the message, 0-based (0 is the chunk AFTER the preview). */
  index:        number;
  content:      string;
  /** Linked-list pointer — null/undefined on the last chunk. */
  nextChunkId?: mongoose.Types.ObjectId;
  createdAt:    Date;
}

export type MessageChunkDoc = mongoose.HydratedDocument<IMessageChunk>;

const MessageChunkSchema = new Schema<IMessageChunk>(
  {
    messageId: { type: Schema.Types.ObjectId, ref: 'ChatMessage' },
    uploadId:  { type: String, trim: true },
    index:     { type: Number, required: true, min: 0 },
    content: {
      type:     String,
      required: true,
      validate: {
        validator: (v: string) => typeof v === 'string' && v.length > 0 && v.length <= LONGTEXT_CHUNK_LIMIT,
        message:   `chunk content must be 1..${LONGTEXT_CHUNK_LIMIT} characters`,
      },
    },
    nextChunkId: { type: Schema.Types.ObjectId, ref: 'MessageChunk' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Ordered fetch once the chunk is bound to a message.
MessageChunkSchema.index({ messageId: 1, index: 1 });

// Idempotent upsert during the upload phase: `(uploadId, index)` pair uniquely
// identifies a chunk so re-sending the same index replaces its content.
MessageChunkSchema.index(
  { uploadId: 1, index: 1 },
  { unique: true, partialFilterExpression: { uploadId: { $type: 'string' } } },
);

// TTL: garbage-collect orphaned upload chunks after 1 hour. The partial
// filter keeps completed chunks (messageId set) around forever.
MessageChunkSchema.index(
  { createdAt: 1 },
  {
    expireAfterSeconds:     60 * 60,
    // In-progress chunks still carry their uploadId; completion clears it.
    // ($exists:false is not allowed in partial indexes, so the old filter
    // was rejected by MongoDB and orphans were never cleaned up.)
    partialFilterExpression: { uploadId: { $type: 'string' } },
  },
);

export const MessageChunk = mongoose.model<IMessageChunk>('MessageChunk', MessageChunkSchema);
