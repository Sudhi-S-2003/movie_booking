import { memo } from 'react';
import { Clock3, MapPin } from 'lucide-react';
import { CardShell, CardCaption } from './Card.js';
import { CalendarTile } from './CalendarTile.js';
import type { ChatMessage } from '../../types.js';

interface EventBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
}

const DAY_FMT = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const TIME_FMT = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** Event card: calendar tile, title, day + time range, location, description. */
export const EventBubble = memo(({ msg, isOwn }: EventBubbleProps) => {
  const e = msg.event;
  if (!e) return <span className="text-sm text-muted">{msg.text}</span>;

  const start = new Date(e.startsAt);
  const end = e.endsAt ? new Date(e.endsAt) : null;
  const valid = !Number.isNaN(start.getTime());
  const sameDay = end && end.toDateString() === start.toDateString();
  const when = valid
    ? `${DAY_FMT.format(start)} · ${TIME_FMT.format(start)}${
        end && !Number.isNaN(end.getTime()) ? ` – ${sameDay ? TIME_FMT.format(end) : `${DAY_FMT.format(end)} ${TIME_FMT.format(end)}`}` : ''
      }`
    : e.startsAt;

  return (
    <CardShell isOwn={isOwn}>
      <div className="flex gap-3 px-3 py-3">
        {valid && <CalendarTile date={start} />}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-semibold leading-snug break-words [overflow-wrap:anywhere]">{e.title}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted"><Clock3 size={12} className="shrink-0" />{when}</p>
          {e.location && (
            <p className="flex items-start gap-1.5 text-xs text-muted break-words"><MapPin size={12} className="mt-0.5 shrink-0" />{e.location}</p>
          )}
        </div>
      </div>
      {e.description && (
        <p className="border-t border-line px-3 py-2 text-xs leading-relaxed text-muted whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{e.description}</p>
      )}
      <CardCaption text={msg.text} shown={[e.title, e.location, e.description]} />
    </CardShell>
  );
});

EventBubble.displayName = 'EventBubble';
