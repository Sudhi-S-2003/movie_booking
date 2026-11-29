import { memo } from 'react';
import { Check, ExternalLink } from 'lucide-react';

export interface BotButton { id: string; label: string; kind: 'reply' | 'url'; url?: string }

/**
 * Full-width stacked actions separated by dividers. Reply buttons send their
 * label; url buttons only open the link. Once answered/expired, reply buttons
 * are disabled and the chosen one is marked with a check (AnsweredState).
 */
export const ButtonsBlock = memo(({ buttons, open, answer, onReply }: {
  buttons: BotButton[];
  open: boolean;
  answer?: string | undefined;
  onReply: (label: string) => void;
}) => (
  <div className="divide-y divide-line border-t border-line" role="group" aria-label="Options">
    {buttons.map((b) => {
      if (b.kind === 'url' && b.url) {
        return (
          <a
            key={b.id}
            href={b.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-ink/5 focus:outline-none focus-visible:bg-ink/5"
          >
            {b.label} <ExternalLink size={13} aria-hidden />
          </a>
        );
      }
      const chosen = !!answer && answer.trim().toLowerCase() === b.label.trim().toLowerCase();
      return (
        <button
          key={b.id}
          type="button"
          disabled={!open}
          aria-pressed={chosen || undefined}
          onClick={() => onReply(b.label)}
          className={`flex w-full items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:bg-ink/5 ${
            chosen ? 'cursor-default bg-primary/10 text-primary' : open ? 'cursor-pointer text-primary hover:bg-primary/10' : 'cursor-not-allowed text-muted/70'
          }`}
        >
          {chosen && <Check size={14} aria-hidden />}
          {b.label}
        </button>
      );
    })}
  </div>
));
ButtonsBlock.displayName = 'ButtonsBlock';
