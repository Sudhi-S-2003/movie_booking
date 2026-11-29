import { memo } from 'react';
import { MapPin, ExternalLink } from 'lucide-react';
import { CardShell, CardAction, CardCaption } from './Card.js';
import type { ChatMessage } from '../../types.js';

interface LocationBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
}

/**
 * Location card: map-style placeholder art (pure CSS/SVG, no third-party
 * tiles), place label + coordinates, and an "Open in maps" row action.
 */
export const LocationBubble = memo(({ msg, isOwn }: LocationBubbleProps) => {
  const l = msg.location;
  if (!l) return <span className="text-sm text-muted">{msg.text}</span>;

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`;

  return (
    <CardShell isOwn={isOwn}>
      <a href={mapsUrl} target="_blank" rel="noopener noreferrer" aria-label="Open location in maps" className="relative block h-32 overflow-hidden bg-surface">
        <svg className="absolute inset-0 h-full w-full text-line" viewBox="0 0 280 128" preserveAspectRatio="none" aria-hidden>
          <rect width="280" height="128" className="fill-current opacity-30" />
          <path d="M0 90 C60 70 90 110 150 85 S240 60 280 75" className="stroke-current" strokeWidth="10" fill="none" />
          <path d="M70 0 L95 128 M190 0 L170 128 M0 35 L280 48" className="stroke-current" strokeWidth="4" fill="none" />
          <path d="M215 95 h40 v25 h-40z M20 10 h35 v18 h-35z" className="fill-current" />
        </svg>
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
          <MapPin size={30} className="fill-primary text-white drop-shadow" />
        </div>
      </a>
      <div className="px-3 py-2.5">
        <p className="line-clamp-2 text-sm font-semibold break-words">{l.label || 'Shared location'}</p>
        <p className="text-xs tabular-nums text-muted">{l.lat.toFixed(5)}, {l.lng.toFixed(5)}</p>
      </div>
      <CardCaption text={msg.text} shown={[l.label]} />
      <CardAction href={mapsUrl} icon={<ExternalLink size={14} />}>Open in maps</CardAction>
    </CardShell>
  );
});

LocationBubble.displayName = 'LocationBubble';
