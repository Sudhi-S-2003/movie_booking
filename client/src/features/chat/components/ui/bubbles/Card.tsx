import React, { createContext, useContext } from 'react';

/** Time + ticks node provided by MessageBubble; CardShell renders it as its footer. */
export const CardMetaContext = createContext<React.ReactNode>(null);

/**
 * Shared shell for "card" bubbles (file, contact, location, date, event,
 * chatbot template, link preview). Cards sit on a neutral surface on both
 * sides so their own colour accents stay readable; own cards get a subtle
 * primary tint + border so alignment is still obvious.
 */
export const CardShell: React.FC<{
  isOwn: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ isOwn, className = '', children }) => {
  const meta = useContext(CardMetaContext);
  return (
  <div
    className={`w-[280px] max-w-full min-w-0 overflow-hidden rounded-2xl border text-ink shadow-sm ${
      isOwn ? 'border-primary/30 bg-primary/10' : 'border-line bg-surface-2'
    } ${className}`}
  >
    {children}
    {meta && <div className="flex justify-end px-3 pb-1.5 pt-0.5">{meta}</div>}
  </div>
  );
};

/** Full-width row action used at the bottom of cards (dividers between rows). */
export const CardAction: React.FC<{
  href?: string;
  onClick?: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
}> = ({ href, onClick, icon, children }) => {
  const cls =
    'flex w-full items-center justify-center gap-1.5 border-t border-line px-3 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-ink/5 focus:outline-none focus-visible:bg-ink/5';
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {icon}
        {children}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cls}>
      {icon}
      {children}
    </button>
  );
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const AUTO_CAPTION = /^(contact|location|date|event|file|photo|image)( shared)?\s*[:\-–]?\s*/i;

/**
 * True when a caption only repeats what the card already shows — e.g. the
 * server/composer fallback text "Contact: Jane", "Location shared", or the
 * card's own title/label.
 */
export const isRedundantCaption = (text: string | undefined, ...shown: Array<string | undefined>): boolean => {
  if (!text?.trim()) return true;
  const clean = text.replace(/^[^\p{L}\p{N}]+/u, '');
  const t = norm(clean);
  const stripped = norm(clean.replace(AUTO_CAPTION, ''));
  if (!stripped || /^(location|contact|date|event) shared$/.test(t)) return true;
  return shown.some((s) => {
    if (!s?.trim()) return false;
    const v = norm(s);
    return v === t || v === stripped || t.includes(v) && t.length - v.length < 16;
  });
};

/** Optional caption under a card; hidden when it only repeats the card's content. */
export const CardCaption: React.FC<{ text?: string; shown?: Array<string | undefined> }> = ({ text, shown = [] }) =>
  !isRedundantCaption(text, ...shown) ? (
    <p className="border-t border-line px-3 py-2 text-sm leading-relaxed break-words [overflow-wrap:anywhere]">{text}</p>
  ) : null;
