import mongoose, { Schema } from 'mongoose';

type Id = mongoose.Types.ObjectId;

/** Supported scopes (OpenID Connect standard set). */
export const OAUTH_SCOPES = ['openid', 'profile', 'email'] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

// ─── Registered apps ("Sign in with ..." clients) ───────────────────────────

export interface IOAuthClient {
  ownerId: Id;
  name: string;
  clientId: string;
  /** bcrypt hash; the raw secret is shown once at creation/rotation. */
  clientSecretHash: string;
  redirectUris: string[];
  logoUrl?: string;
  revokedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const OAuthClientSchema = new Schema<IOAuthClient>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    clientId: { type: String, required: true, unique: true },
    clientSecretHash: { type: String, required: true, select: false },
    redirectUris: { type: [String], required: true, validate: (v: string[]) => v.length > 0 && v.length <= 10 },
    logoUrl: { type: String, maxlength: 500 },
    revokedAt: { type: Date },
  },
  { timestamps: true },
);

export const OAuthClient = mongoose.model<IOAuthClient>('OAuthClient', OAuthClientSchema);

// ─── Authorization codes (single use, 60s) ──────────────────────────────────

export interface IOAuthCode {
  codeHash: string;
  clientId: string;
  userId: Id;
  redirectUri: string;
  scopes: OAuthScope[];
  codeChallenge: string;
  nonce?: string;
  expiresAt: Date;
}

const OAuthCodeSchema = new Schema<IOAuthCode>({
  codeHash: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  redirectUri: { type: String, required: true },
  scopes: { type: [String], required: true },
  codeChallenge: { type: String, required: true },
  nonce: { type: String, maxlength: 200 },
  expiresAt: { type: Date, required: true },
});
OAuthCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OAuthCode = mongoose.model<IOAuthCode>('OAuthCode', OAuthCodeSchema);

// ─── Access tokens (opaque, stored hashed) ──────────────────────────────────

export interface IOAuthToken {
  tokenHash: string;
  clientId: string;
  userId: Id;
  scopes: OAuthScope[];
  expiresAt: Date;
  revokedAt?: Date;
}

const OAuthTokenSchema = new Schema<IOAuthToken>({
  tokenHash: { type: String, required: true, unique: true },
  clientId: { type: String, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  scopes: { type: [String], required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date },
});
OAuthTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OAuthToken = mongoose.model<IOAuthToken>('OAuthToken', OAuthTokenSchema);
