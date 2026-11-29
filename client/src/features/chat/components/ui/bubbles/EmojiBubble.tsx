import { memo } from 'react';

interface EmojiBubbleProps {
  msg: {
    text?: string;
    emoji?: string;
  };
}

/**
 * Single sent emoji (contentType "emoji"): large glyph, no bubble, no looping
 * animation — the row's own subtle entrance is enough.
 */
export const EmojiBubble = memo(({ msg }: EmojiBubbleProps) => {
  const glyph = (msg.emoji || msg.text || '').trim();
  return (
    <span role="img" aria-label={glyph} className="inline-block select-none px-0.5 text-[41px] leading-none sm:text-[48px]">
      {glyph}
    </span>
  );
});

EmojiBubble.displayName = 'EmojiBubble';
