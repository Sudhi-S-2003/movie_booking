import React, { memo, useState, useCallback, useEffect } from 'react';
import { motion } from 'framer-motion';
import { MessageActions } from './MessageActions.js';
import { ReplyPreview } from './ReplyPreview.js';
import { MessageText } from './MessageText.js';
import { MessageStatus } from './MessageStatus.js';
import type { IssueMessage } from '../types.js';

export interface MessageBubbleProps {
  msg: IssueMessage;
  isOwn: boolean;
  isSameGroupPrev: boolean;
  isSameGroupNext: boolean;
  showDateSeparator: boolean;
  dateLabel: string;
  isSending?: boolean;
  isHighlighted?: boolean;
  onReply?: (msg: IssueMessage) => void;
  onJumpToMessage?: (messageId: string) => void;
}

/**
 * Support-thread bubble. Same anatomy as the chat thread: 18px radius with a
 * 6px sender-side corner on the first bubble of a run, inline time/ticks with
 * a reserved spacer so text never overlaps them, subtle role chip.
 */
export const MessageBubble = memo(
  ({
    msg,
    isOwn,
    isSameGroupPrev,
    isSameGroupNext,
    showDateSeparator,
    dateLabel,
    isSending,
    isHighlighted,
    onReply,
    onJumpToMessage,
  }: MessageBubbleProps) => {
    const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
    const closeMenu = useCallback(() => setMenuPos(null), []);
    const [flash, setFlash] = useState(false);
    const [isFresh] = useState(() => Date.now() - new Date(msg.createdAt).getTime() < 8000);
    useEffect(() => {
      if (!isHighlighted) return;
      setFlash(true);
      const t = window.setTimeout(() => setFlash(false), 1400);
      return () => window.clearTimeout(t);
    }, [isHighlighted]);

    const handleContextMenu = useCallback((e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setMenuPos({ x: e.clientX, y: e.clientY });
    }, []);

    const firstOfRun = !isSameGroupPrev || showDateSeparator;
    const lastOfRun = !isSameGroupNext;
    const isFailed = msg._status === 'failed';
    const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();

    const meta = (
      <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-none tabular-nums ${isOwn ? 'text-white/75' : 'text-muted'}`}>
        {time}
        {isOwn && <MessageStatus status={msg.deliveryStatus} isSending={isSending} isFailed={isFailed} />}
      </span>
    );

    return (
      <React.Fragment>
        {showDateSeparator && (
          <div className="my-3 flex justify-center">
            <span className="rounded-full border border-line bg-surface/90 px-3 py-1 text-[11px] font-semibold text-muted shadow-sm">
              {dateLabel}
            </span>
          </div>
        )}

        <motion.div
          data-msg-id={msg._id}
          initial={isFresh ? (isOwn ? { opacity: 0, scale: 0.96 } : { opacity: 0, y: 6 }) : false}
          animate={{
            opacity: isSending ? 0.7 : 1,
            y: 0,
            scale: 1,
            backgroundColor: flash ? 'rgba(139,92,246,0.14)' : 'rgba(139,92,246,0)',
          }}
          transition={{ duration: isOwn ? 0.14 : 0.16, ease: 'easeOut' }}
          className={`flex w-full min-w-0 items-end gap-2 rounded-xl px-1 ${isOwn ? 'flex-row-reverse' : 'flex-row'} ${
            firstOfRun ? 'mt-3.5' : 'mt-0.5'
          }`}
        >
          {!isOwn && (
            <div className="h-7 w-7 flex-shrink-0">
              {lastOfRun && (
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-muted">
                  {msg.senderName?.[0]?.toUpperCase() || 'U'}
                </div>
              )}
            </div>
          )}

          <div className={`flex min-w-0 max-w-[85%] flex-col sm:max-w-[65%] ${isOwn ? 'items-end' : 'items-start'}`}>
            {firstOfRun && (
              <span className="mb-0.5 flex items-center gap-1.5 px-3 text-xs">
                <span className={`font-semibold ${isOwn ? 'text-primary' : 'text-ink'}`}>{msg.senderName}</span>
                {msg.senderRole && (
                  <span className="rounded bg-ink/5 px-1 py-px text-[10px] font-medium uppercase tracking-wide text-muted">{msg.senderRole}</span>
                )}
              </span>
            )}

            <div className="group/bubble relative min-w-0 max-w-full" onContextMenu={!isSending ? handleContextMenu : undefined}>
              {!isSending && onReply && (
                <MessageActions text={msg.text} isOwn={isOwn} onReply={() => onReply(msg)} menuPos={menuPos} onCloseMenu={closeMenu} />
              )}

              <div
                className={`relative min-w-0 max-w-full rounded-[18px] px-3 py-1.5 text-[15px] leading-snug break-words [overflow-wrap:anywhere] [&_a]:break-all shadow-sm ${
                  isOwn ? 'bg-primary text-white' : 'bg-surface-2 text-ink'
                } ${firstOfRun ? (isOwn ? 'rounded-tr-[6px]' : 'rounded-tl-[6px]') : ''} ${isFailed ? 'ring-2 ring-red-500/50' : ''}`}
              >
                {msg.replyTo && (
                  <ReplyPreview
                    senderName={msg.replyTo.senderName}
                    text={msg.replyTo.text}
                    compact
                    isOwn={isOwn}
                    onClick={onJumpToMessage ? () => onJumpToMessage(msg.replyTo?.messageId || '') : undefined}
                  />
                )}

                <MessageText
                  text={msg.text}
                  isOwn={isOwn}
                  trailing={<span aria-hidden className={`inline-block h-3 align-baseline ${isOwn ? 'w-[4.75rem]' : 'w-[3.75rem]'}`} />}
                />
                <span className="absolute bottom-1 right-2">{meta}</span>
              </div>
            </div>
          </div>
        </motion.div>
      </React.Fragment>
    );
  },
);

MessageBubble.displayName = 'MessageBubble';
