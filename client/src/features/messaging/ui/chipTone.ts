/** Visual variant of inline message chips: chat (emerald) or support (pink). */
export type ChipTone = 'chat' | 'support';

/** Classes for a chip inside the sender's own (coloured) bubble. */
export const OWN_CHIP: Record<ChipTone, string> = {
  chat: 'bg-black/20 hover:bg-black/30 ring-1 ring-inset ring-white/10',
  support: 'bg-white/[0.08] hover:bg-white/[0.15]',
};

/** Accent used for #hashtags in other people's bubbles. */
export const HASHTAG_CHIP: Record<ChipTone, string> = {
  chat: 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/15',
  support: 'bg-accent-pink/10 hover:bg-accent-pink/20 text-accent-pink border border-accent-pink/15',
};

export const OTHER_CHIP = 'bg-accent-blue/10 hover:bg-accent-blue/20 text-accent-blue border border-accent-blue/15';
