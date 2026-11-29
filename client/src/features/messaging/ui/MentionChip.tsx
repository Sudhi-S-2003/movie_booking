import React from 'react';
import { AtSign, Hash } from 'lucide-react';
import { HASHTAG_CHIP, OTHER_CHIP, OWN_CHIP, type ChipTone } from './chipTone.js';

interface MentionChipProps {
  text: string;
  type: 'mention' | 'hashtag';
  href: string;
  isOwn?: boolean;
  tone?: ChipTone;
}

/** Inline @mention / #hashtag chip rendered inside a message bubble. */
export const MentionChip: React.FC<MentionChipProps> = ({ text, type, href, isOwn, tone = 'chat' }) => {
  const isMention = type === 'mention';
  const Icon = isMention ? AtSign : Hash;
  const label = text.replace(/^[@#]/, '');
  const color = isOwn ? `${OWN_CHIP[tone]} text-white/90` : isMention ? OTHER_CHIP : HASHTAG_CHIP[tone];

  return (
    <a
      href={href}
      target={isMention ? undefined : '_self'}
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 mx-0.5 rounded-md text-xs font-bold no-underline transition-all duration-150 hover:brightness-125 ${color}`}
    >
      <Icon size={9} strokeWidth={2.5} className="opacity-60" />
      <span className="tracking-tight">{label}</span>
    </a>
  );
};
