import mongoose, { Schema, type Types } from 'mongoose';

/** One theme per reseller portal (the default portal belongs to the super admin). */
export interface ITheme {
  ownerId: Types.ObjectId;
  draft: Record<string, unknown>;
  published: Record<string, unknown> | null;
  publishedAt: Date | null;
  updatedBy: Types.ObjectId | null;
  /** Bumped on every write; clients send it back to avoid lost updates. */
  version: number;
  updatedAt?: Date;
}

const ThemeSchema = new Schema<ITheme>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    draft: { type: Schema.Types.Mixed, required: true },
    published: { type: Schema.Types.Mixed, default: null },
    publishedAt: { type: Date, default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    version: { type: Number, default: 0 },
  },
  { timestamps: true, minimize: false },
);

export const Theme = mongoose.model<ITheme>('Theme', ThemeSchema);
