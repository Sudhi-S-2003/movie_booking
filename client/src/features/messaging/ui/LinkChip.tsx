import React from 'react';
import { ExternalLink } from 'lucide-react';
import { extractDomain } from '../../../utils/social-resolver.js';
import { OTHER_CHIP, OWN_CHIP, type ChipTone } from './chipTone.js';

interface LinkChipProps {
  href: string;
  text: string;
  isOwn?: boolean;
  tone?: ChipTone;
}

/** Inline URL chip rendered inside a message bubble. */
export const LinkChip: React.FC<LinkChipProps> = ({ href, text, isOwn, tone = 'chat' }) => {
  const domain = extractDomain(href);
  const display = text.length > 45 ? `${text.substring(0, 45)}…` : text;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-md text-xs font-medium no-underline transition-all duration-150 ${
        isOwn ? `${OWN_CHIP[tone]} text-white underline decoration-white/20 underline-offset-2` : OTHER_CHIP
      }`}
    >
      <ExternalLink size={9} className="flex-shrink-0 opacity-60" />
      <span className="truncate max-w-[180px]">{display}</span>
      <span className="text-[11px] opacity-40 flex-shrink-0 hidden sm:inline ml-0.5">{domain}</span>
    </a>
  );
};
