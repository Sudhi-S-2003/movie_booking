import { memo } from 'react';
import { CardShell, CardCaption } from './Card.js';
import { CalendarTile } from './CalendarTile.js';
import type { ChatMessage } from '../../types.js';

interface DateBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
}

const FULL_FMT = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Shared date: calendar tile (month/day) + full date + optional label. */
export const DateBubble = memo(({ msg, isOwn }: DateBubbleProps) => {
  const d = msg.date;
  if (!d) return <span className="text-sm text-muted">{msg.text}</span>;

  const parsed = new Date(`${d.iso.slice(0, 10)}T00:00:00Z`);
  const valid = !Number.isNaN(parsed.getTime());

  return (
    <CardShell isOwn={isOwn}>
      <div className="flex items-center gap-3 px-3 py-3">
        {valid && <CalendarTile date={parsed} utc />}
        <div className="min-w-0">
          <p className="text-sm font-semibold break-words">{valid ? FULL_FMT.format(parsed) : d.iso}</p>
          {d.label && <p className="whitespace-pre-wrap text-xs text-muted break-words [overflow-wrap:anywhere]">{d.label}</p>}
        </div>
      </div>
      <CardCaption text={msg.text} shown={[d.label, d.iso, valid ? FULL_FMT.format(parsed) : undefined]} />
    </CardShell>
  );
});

DateBubble.displayName = 'DateBubble';
