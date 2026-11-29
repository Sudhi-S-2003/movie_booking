import { memo } from 'react';
import { Users } from 'lucide-react';

/** System-style pill shown when the bot hands the conversation to people. */
export const HandoffNotice = memo(({ target }: { target: 'ticket' | 'member' }) => (
  <div className="mt-2 flex justify-start">
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs font-medium text-muted">
      <Users size={12} aria-hidden />
      {target === 'ticket' ? "A support ticket was opened — the team will reply here" : "You're now chatting with the team"}
    </span>
  </div>
));
HandoffNotice.displayName = 'HandoffNotice';
