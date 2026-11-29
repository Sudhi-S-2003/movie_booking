import { memo, useState } from 'react';
import { Phone, Copy, Check, MessageCircle } from 'lucide-react';
import { gradientForName } from './helpers.js';
import { CardShell, CardCaption } from './Card.js';
import type { ChatMessage } from '../../types.js';

interface ContactBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
}

/** Shared contact card: initials avatar, name, number, and call / message / copy row actions. */
export const ContactBubble = memo(({ msg, isOwn }: ContactBubbleProps) => {
  const [copied, setCopied] = useState(false);
  const c = msg.contact;

  if (!c) return <span className="text-sm text-muted">{msg.text}</span>;

  const fullPhone = `${c.countryCode}${c.phone}`;
  const name = (c.name && c.name.trim()) || fullPhone;
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const waUrl = `https://wa.me/${fullPhone.replace(/[^\d]/g, '')}`;

  const copyPhone = async () => {
    try {
      await navigator.clipboard.writeText(fullPhone);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };

  const action = 'flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-ink/5 focus:outline-none focus-visible:bg-ink/5';

  return (
    <CardShell isOwn={isOwn}>
      <div className="flex items-center gap-3 px-3 py-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-bold text-white ${gradientForName(name)}`}>
          {initials || '?'}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="truncate text-xs tabular-nums text-muted">{fullPhone}</p>
        </div>
      </div>
      <div className="flex divide-x divide-line border-t border-line">
        <a href={`tel:${fullPhone}`} className={action} aria-label={`Call ${name}`}>
          <Phone size={14} /> Call
        </a>
        <a href={waUrl} target="_blank" rel="noopener noreferrer" className={action} aria-label={`Message ${name}`}>
          <MessageCircle size={14} /> Message
        </a>
        <button type="button" onClick={() => void copyPhone()} className={action} aria-label="Copy number">
          {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <CardCaption text={msg.text} shown={[name, fullPhone, c.phone]} />
    </CardShell>
  );
});

ContactBubble.displayName = 'ContactBubble';
