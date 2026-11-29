export const normalizeTier = (tier: string): string => (tier || 'standard').toLowerCase();

/** Visual identity per seat tier: accent for available seats and the legend. */
export interface TierColor { ring: string; text: string; dot: string; hover: string }

export const TIER_COLORS: Record<string, TierColor> = {
  standard: { ring: 'border-emerald-500/60', text: 'text-emerald-400', dot: 'bg-emerald-500', hover: 'hover:bg-emerald-500/15' },
  premium: { ring: 'border-sky-400/60', text: 'text-sky-400', dot: 'bg-sky-400', hover: 'hover:bg-sky-400/15' },
  recliner: { ring: 'border-violet-400/60', text: 'text-violet-400', dot: 'bg-violet-400', hover: 'hover:bg-violet-400/15' },
  vip: { ring: 'border-amber-400/60', text: 'text-amber-400', dot: 'bg-amber-400', hover: 'hover:bg-amber-400/15' },
};

export const getTierColor = (tier: string): TierColor => TIER_COLORS[normalizeTier(tier)] ?? TIER_COLORS.standard!;

/** Default ticket price per tier (INR); mirrors server DEFAULT_TIER_PRICES. Showtime overrides win. */
export const PRICE_MAP: Record<string, number> = { standard: 150, premium: 280, recliner: 450, vip: 650 };

export const TIER_LABELS: Record<string, string> = { standard: 'Standard', premium: 'Premium', recliner: 'Recliner', vip: 'VIP' };

/** Wider seats for lounge tiers. */
export const isWideTier = (tier: string) => tier === 'recliner' || tier === 'vip';

export const formatINR = (n: number) => `₹${n.toLocaleString('en-IN')}`;
