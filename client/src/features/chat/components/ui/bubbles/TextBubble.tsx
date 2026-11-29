import React, { memo, useMemo } from 'react';
import { MessageText } from '../MessageText.js';
import { ReplyPreview } from '../ReplyPreview.js';
import { LinkPreview, firstUrl } from './LinkPreview.js';
import type { ChatMessage } from '../../types.js';

interface TextBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
  isSameGroupPrev: boolean;
  showDateSeparator: boolean;
  isFailed: boolean;
  onJumpToMessage?: (messageId: string) => void;
  /** Time + ticks rendered inside the bubble, bottom-right. */
  meta?: React.ReactNode;
  metaWidth?: 'own' | 'other';
}

/**
 * Standard bubble — rich text with linkify, mentions, social chips. Mirrors
 * the original `MessageBubble` content block so backward-compat is trivial
 * for any message with `contentType === 'text'` (or the implicit legacy
 * default on old DB rows).
 */
/**
 * Emoji-only text (1–3 pictographs, nothing else) renders "jumbo" without a
 * bubble background, like WhatsApp / iMessage / Slack.
 */
const JUMBO_EMOJI_RE = /^(?:\p{Extended_Pictographic}(?:️|‍|\p{Emoji_Modifier}|\p{Extended_Pictographic})*|\p{Regional_Indicator}{2})+$/u;
type SegmenterCtor = new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<unknown> };
const countGraphemes = (t: string): number => {
  const Seg = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  return Seg ? Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(t)).length : Array.from(t).length;
};
export const isJumboEmoji = (text: string): boolean => {
  const t = text.replace(/\s+/g, '');
  if (!t || t.length > 40 || !JUMBO_EMOJI_RE.test(t)) return false;
  return countGraphemes(t) <= 3;
};

const JUMBO_SIZE: Record<number, string> = {
  1: 'text-[41px] sm:text-[48px]',
  2: 'text-[34px] sm:text-[40px]',
  3: 'text-[27px] sm:text-[32px]',
};

export const TextBubble = memo(({ msg, isOwn, isSameGroupPrev, showDateSeparator, isFailed, onJumpToMessage, meta, metaWidth = 'own' }: TextBubbleProps) => {
  const jumbo = useMemo(() => !msg.replyTo && isJumboEmoji(msg.text ?? ''), [msg.text, msg.replyTo]);

  if (jumbo) {
    return (
      <div className={`flex flex-col gap-0.5 ${isOwn ? 'items-end' : 'items-start'}`}>
        <div
          role="img"
          aria-label={msg.text}
          // 1 emoji → 48px, 2 → 40px, 3 → 32px; ×0.85 on phones.
          className={`select-none leading-none ${JUMBO_SIZE[Math.min(3, countGraphemes(msg.text.replace(/\s+/g, '')))] ?? JUMBO_SIZE[3]} ${isFailed ? 'rounded-xl ring-2 ring-red-500/50' : ''}`}
        >
          {msg.text.trim()}
        </div>
        {meta && <div className="px-0.5">{meta}</div>}
      </div>
    );
  }

  const firstOfRun = !isSameGroupPrev || showDateSeparator;
  const url = firstUrl(msg.text);
  // Invisible inline spacer: reserves room on the last line so the absolutely
  // positioned time/ticks never overlap the text (short text keeps the meta
  // inline-trailing; long text wraps it onto its own line automatically).
  const spacer = meta ? (
    <span aria-hidden className={`inline-block h-3 align-baseline ${metaWidth === 'own' ? 'w-[4.75rem]' : 'w-[3.75rem]'}`} />
  ) : null;

  return (
    <div
      className={`relative min-w-0 rounded-[18px] px-3 py-1.5 text-[15px] leading-snug break-words [overflow-wrap:anywhere] [&_a]:break-all shadow-sm ${
        isOwn
          ? 'bg-primary text-white'
          : 'bg-surface-2 text-ink'
      } ${firstOfRun ? (isOwn ? 'rounded-tr-[6px]' : 'rounded-tl-[6px]') : ''} ${isFailed ? 'ring-2 ring-red-500/50' : ''}`}
    >
      {msg.replyTo && (
        <ReplyPreview
          senderName={msg.replyTo.senderName}
          text={msg.replyTo.text}
          isOwn={isOwn}
          {...(onJumpToMessage ? { onClick: () => onJumpToMessage(msg.replyTo!.messageId) } : {})}
        />
      )}
      {url ? (
        <>
          <MessageText text={msg.text} isOwn={isOwn} />
          <LinkPreview url={url} isOwn={isOwn} />
          {meta && <div className="mt-1 flex justify-end">{meta}</div>}
        </>
      ) : (
        <>
          <MessageText text={msg.text} isOwn={isOwn} trailing={spacer} />
          {meta && <span className="absolute bottom-1 right-2">{meta}</span>}
        </>
      )}
    </div>
  );
});

TextBubble.displayName = 'TextBubble';
