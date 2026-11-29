import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const DEV_ONLY_SECRET = 'dev-only-insecure-secret-change-me-0000000000';

/**
 * Hosting dashboards often store blank or quoted values. Trim whitespace and
 * surrounding quotes, and treat an empty value as unset, so an empty optional
 * variable never crashes startup.
 */
const clean = (v: unknown) => {
  if (typeof v !== 'string') return v;
  const t = v.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return t === '' ? undefined : t;
};
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(clean, schema.optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    /** Deployment stage. `staging` enables the one-time database reset + reseed on start. */
    RUNNING_ENV: z.enum(['development', 'staging', 'production']).default('staging'),
    /** Change to run the staging reset again (each id runs once per database). */
    STAGING_RESET_ID: z.string().min(1).default('v3'),
    /** Demo data volume: full (7 days of shows) or compact (3 days, fewer bookings). Unset: staging reset → compact, npm run seed → full. */
    SEED_SIZE: z.enum(['full', 'compact']).optional(),
    /** Password for seeded demo accounts. */
    SEED_USER_PASSWORD: z.string().min(8).default('Demo@12345'),
    PORT: z.coerce.number().int().positive().default(5000),
    MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017/saas-platform'),
    /** Signs access JWTs. Must be >= 32 chars in production. */
    JWT_SECRET: z.string().min(1).default(DEV_ONLY_SECRET),
    /**
     * Separate key for HMAC-signed URLs, captcha challenges and webhook URLs,
     * so a leak of one key does not compromise the other. Falls back to a
     * value derived from JWT_SECRET when unset (see `signingKey`).
     */
    SIGNING_SECRET: optional(z.string()),
    JWT_EXPIRES_IN: z.string().default('15m'),
    FRONTEND_URL: z.string().url().default('http://localhost:5173'),
    /** Extra allowed CORS origins (comma separated), e.g. reseller white-label domains. */
    CORS_EXTRA_ORIGINS: z.string().default(''),
    API_URL: z.string().url().default('http://localhost:5000'),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    APP_NAME: z.string().default('Nexus Platform'),
    /** Number of reverse-proxy hops to trust for client IP (0 = none). */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    /** Protected super admin bootstrap. Created/protected on startup when set. */
    SUPER_ADMIN_EMAIL: optional(z.string().toLowerCase().email('must be a plain email address, without quotes')),
    SUPER_ADMIN_PASSWORD: optional(z.string().min(12, 'must be at least 12 characters')),
    SUPER_ADMIN_NAME: z.string().default('Platform Owner'),
    TELINFY_WEBHOOK_SECRET: optional(z.string()),
    /** Hard cap on members per group conversation (per-group caps may only lower it). */
    CHAT_MAX_GROUP_MEMBERS: z.coerce.number().int().min(2).default(5000),
    /**
     * Guest-link chats only (billed to the owner; never signed-in users): messages per guest
     * conversation per minute (burst) / per rolling hour. Generous on purpose: only scripts hit them.
     */
    GUEST_CHAT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    GUEST_CHAT_PER_HOUR: z.coerce.number().int().min(1).default(10_000),
    /** Seller details printed on invoices. GST applies only when PLATFORM_GSTIN is set (see billing/gst.ts). */
    PLATFORM_LEGAL_NAME: z.string().default('Nexus Platform'),
    PLATFORM_ADDRESS: z.string().default(''),
    PLATFORM_GSTIN: optional(z.string().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'must be a valid 15-character GSTIN')),
    GST_RATE_PERCENT: z.coerce.number().min(0).max(28).default(18),
    /** Outgoing webhooks: disable an endpoint after this many consecutive failed deliveries. */
    WEBHOOK_MAX_CONSECUTIVE_FAILURES: z.coerce.number().int().min(1).default(15),
    /**
     * Dedicated key (>= 32 chars) for encrypting outgoing-webhook signing
     * secrets at rest. Required in production; a fixed dev-only default is
     * used elsewhere. Rotation: move the old value to
     * WEBHOOK_SECRET_KEY_PREVIOUS and set a new one; endpoints still holding
     * old-key secrets keep working until their secret is rotated.
     */
    WEBHOOK_SECRET_KEY: optional(z.string()),
    /**
     * Optional chat API key kept in sync on every start, owned by the super
     * admin (see apiKey.bootstrap.ts). Lets external sites keep fixed
     * credentials across staging resets. Set both or neither.
     */
    CHAT_API_KEY: optional(z.string().regex(/^ak_[A-Za-z0-9_-]{16,64}$/, 'must look like ak_ followed by 16-64 letters, digits, "-" or "_"')),
    CHAT_API_SECRET: optional(z.string().min(32, 'must be at least 32 characters').max(200)),
    WEBHOOK_SECRET_KEY_PREVIOUS: optional(z.string()),
  })
  .superRefine((v, ctx) => {
    if (v.NODE_ENV === 'production') {
      if (v.JWT_SECRET === DEV_ONLY_SECRET || v.JWT_SECRET.length < 32) {
        ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'must be set to >= 32 random chars in production' });
      }
      if (v.SIGNING_SECRET !== undefined && v.SIGNING_SECRET.length < 32) {
        ctx.addIssue({ code: 'custom', path: ['SIGNING_SECRET'], message: 'must be >= 32 chars' });
      }
      if (v.WEBHOOK_SECRET_KEY === undefined || v.WEBHOOK_SECRET_KEY.length < 32) {
        ctx.addIssue({ code: 'custom', path: ['WEBHOOK_SECRET_KEY'], message: 'must be set to >= 32 random chars in production' });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export type Env = z.infer<typeof envSchema>;

if (env.NODE_ENV !== 'production' && env.JWT_SECRET === DEV_ONLY_SECRET) {
  console.warn('⚠️  Using development JWT secret. Set JWT_SECRET before deploying.');
}
