import mongoose from 'mongoose';
import { Theme, type ITheme } from './theme.model.js';
import { DEFAULT_THEME, withDefaults, type ThemeConfig } from './theme.schema.js';
import { User } from '../../models/user.model.js';
import { UserRole } from '../../constants/enums.js';
import { Errors } from '../../core/http/errors.js';
import { getDefaultReseller } from '../tenancy/tenancy.service.js';

type Actor = { _id: unknown; role: string };

/**
 * Whose theme may `actor` edit?
 *  - a reseller: only its own portal (any other id is refused);
 *  - staff: any reseller portal, defaulting to the platform's own portal;
 *  - everyone else: nobody's.
 */
export const resolveThemeOwner = async (actor: Actor, requestedId?: string): Promise<string> => {
  const self = String(actor._id);
  if (actor.role === UserRole.RESELLER) {
    if (requestedId && requestedId !== self) throw Errors.forbidden('You can only customise your own website');
    return self;
  }
  if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.ADMIN) {
    if (!requestedId) {
      const root = await getDefaultReseller();
      if (!root) throw Errors.notFound('Default portal');
      return String(root._id);
    }
    if (!mongoose.isValidObjectId(requestedId)) throw Errors.badRequest('Invalid reseller');
    const owner = await User.findById(requestedId).select('role').lean();
    if (!owner || (owner.role !== UserRole.RESELLER && owner.role !== UserRole.SUPER_ADMIN)) throw Errors.notFound('Reseller');
    return requestedId;
  }
  throw Errors.forbidden('Only resellers can customise a website');
};

const same = (a: ThemeConfig, b: ThemeConfig) => JSON.stringify(a) === JSON.stringify(b);

const view = (doc: ITheme | null) => {
  const draft = doc ? withDefaults(doc.draft) : DEFAULT_THEME;
  const published = doc?.published ? withDefaults(doc.published) : DEFAULT_THEME;
  return {
    draft,
    published,
    isPublished: Boolean(doc?.published),
    publishedAt: doc?.publishedAt ?? null,
    updatedAt: doc?.updatedAt ?? null,
    version: doc?.version ?? 0,
    hasUnpublishedChanges: !same(draft, published),
  };
};

export type ThemeEditorView = ReturnType<typeof view>;

/** The live (published) theme of a portal; the default theme when none is published. */
export const getPublishedTheme = async (ownerId: string | undefined): Promise<ThemeConfig> => {
  if (!ownerId) return DEFAULT_THEME;
  const doc = await Theme.findOne({ ownerId }).select('published').lean();
  return doc?.published ? withDefaults(doc.published) : DEFAULT_THEME;
};

export const getEditorTheme = async (ownerId: string) => view(await Theme.findOne({ ownerId }).lean<ITheme>());

const CONFLICT = 'This theme was changed somewhere else. Reload to get the latest version.';

/**
 * Save the draft. `expectedVersion` guards against overwriting a newer draft
 * saved from another tab: when given, the write only matches that version
 * (0 = "no theme saved yet"; a duplicate insert then fails as a conflict).
 */
export const saveDraft = async (ownerId: string, actorId: unknown, draft: ThemeConfig, expectedVersion?: number) => {
  const guarded = expectedVersion !== undefined;
  const filter: Record<string, unknown> = guarded ? { ownerId, version: expectedVersion } : { ownerId };
  try {
    const doc = await Theme.findOneAndUpdate(
      filter,
      { $set: { draft, updatedBy: actorId }, $inc: { version: 1 } },
      { returnDocument: 'after', upsert: !guarded || expectedVersion === 0 },
    ).lean<ITheme>();
    if (!doc) throw Errors.conflict(CONFLICT);
    return view(doc);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw Errors.conflict(CONFLICT);
    throw err;
  }
};

/** Make the current draft the live theme. */
export const publishDraft = async (ownerId: string, actorId: unknown) => {
  const current = await Theme.findOne({ ownerId }).lean<ITheme>();
  const draft = current ? withDefaults(current.draft) : DEFAULT_THEME;
  const doc = await Theme.findOneAndUpdate(
    { ownerId },
    { $set: { draft, published: draft, publishedAt: new Date(), updatedBy: actorId }, $inc: { version: 1 } },
    { returnDocument: 'after', upsert: true },
  ).lean<ITheme>();
  return view(doc);
};

/** Reset the draft to the platform default (publish separately to go live). */
export const resetDraft = (ownerId: string, actorId: unknown) => saveDraft(ownerId, actorId, DEFAULT_THEME);

/** Throw away unpublished changes. */
export const discardDraft = async (ownerId: string, actorId: unknown) => {
  const doc = await Theme.findOne({ ownerId }).lean<ITheme>();
  return saveDraft(ownerId, actorId, doc?.published ? withDefaults(doc.published) : DEFAULT_THEME);
};
