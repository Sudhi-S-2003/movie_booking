import { memo } from 'react';
import { MessageText } from '../../../MessageText.js';

/** Plain text (newlines kept, URLs linkified via MessageText; no markdown). */
export const TextBlock = memo(({ text }: { text: string }) => (
  <div className="px-3 py-2 text-[15px] leading-snug text-ink break-words [overflow-wrap:anywhere]">
    <MessageText text={text} isOwn={false} />
  </div>
));
TextBlock.displayName = 'TextBlock';
