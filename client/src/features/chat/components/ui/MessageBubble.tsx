import React, { memo, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Ban, Copy, Check, Forward, Info, MoreHorizontal, Plus, Reply, RotateCw, Trash2 } from 'lucide-react';
import { MessageStatus } from './MessageStatus.js';
import { ForwardModal } from './ForwardModal.js';
import { MessageInfoDrawer } from './MessageInfoDrawer.js';
import { EmojiPicker } from './EmojiPicker.js';
import { Menu, type MenuItem } from '../../../../components/ui/index.js';
import { toast } from '../../../../utils/toast.js';
import { ReplyPreview } from './ReplyPreview.js';
import { isJumboEmoji } from './bubbles/TextBubble.js';
import { CardMetaContext } from './bubbles/Card.js';
import { BotBubble } from './bubbles/bot/BotBubble.js';

const CARD_TYPES = new Set<string>(['file', 'contact', 'location', 'date', 'event', 'bot']);
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
import {
  TextBubble,
  EmojiBubble,
  ContactBubble,
  LocationBubble,
  ImageBubble,
  FileBubble,
  SystemBubble,
  DateBubble,
  EventBubble,
  LongTextBubble,
} from './bubbles/index.js';
import type { ChatMessage } from '../types.js';

interface MessageBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
  isSameGroupPrev: boolean;
  isSameGroupNext: boolean;
  showDateSeparator: boolean;
  dateLabel: string;
  isHighlighted?: boolean;
  onReply?: (msg: ChatMessage) => void;
  onDelete?: (messageId: string) => void;
  onRetry?: (messageId: string) => void;
  onJumpToMessage?: (messageId: string) => void;
  /** Group conversation: show sender names + avatars for others. */
  isGroup?: boolean;
  /** Reactions groundwork: when provided, the toolbar shows a quick-reaction bar. */
  onReact?: (msg: ChatMessage, emoji: string) => void;
  /** Bot messages: interactive part answerable / latest bot message / send a reply label. */
  botOpen?: boolean;
  botIsLatest?: boolean;
  onQuickReply?: (label: string) => void;
  /** Signed-link guest (website visitor): no Forward or Info (both need an account). */
  guest?: boolean;
}

/**
 * Copy text. The async Clipboard API is refused inside an iframe that lacks
 * `allow="clipboard-write"` (and on plain http), so fall back to the legacy
 * copy command, which works from a click in any frame.
 */
const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
};

/**
 * Dispatcher that routes to the per-type bubble renderer. Owns the shared
 * wrapping concerns (avatar, sender name, timestamp, delivery status,
 * own/other alignment, hover actions) so each bubble component only has to
 * render its inner content.
 *
 * Backward-compat: legacy rows with no `contentType` (or with `'text'`)
 * fall through to TextBubble; the emoji/contact/location branches only
 * trigger when the payload is actually present.
 */
export const MessageBubble = memo(
  ({
    msg,
    isOwn,
    isSameGroupPrev,
    isSameGroupNext,
    showDateSeparator,
    dateLabel,
    isHighlighted,
    onReply,
    onDelete,
    onRetry,
    onJumpToMessage,
    isGroup,
    onReact,
    botOpen,
    botIsLatest,
    onQuickReply,
    guest = false,
  }: MessageBubbleProps) => {
    const [copied, setCopied] = useState(false);
    const [actionsOpen, setActionsOpen] = useState(false);
    const [forwardOpen, setForwardOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    const [reactPickerOpen, setReactPickerOpen] = useState(false);
    const [isFresh] = useState(() => Date.now() - new Date(msg.createdAt).getTime() < 8000 && (!isOwn || !!msg._status));
    // Jump-to highlight is a brief flash, never a persistent band.
    const [flash, setFlash] = useState(false);
    useEffect(() => {
      if (!isHighlighted) return;
      setFlash(true);
      const t = window.setTimeout(() => setFlash(false), 1400);
      return () => window.clearTimeout(t);
    }, [isHighlighted]);
    const pressTimer = useRef<number | null>(null);
    const isSending = msg._status === 'sending';
    const isFailed = msg._status === 'failed';
    const isDeleted = !msg.isSystem && msg.contentType === 'system' && /^this message was deleted$/i.test(msg.text ?? '');
    const isSystemMsg = !isDeleted && (msg.isSystem || msg.contentType === 'system');
    const isEmoji = msg.contentType === 'emoji';

    // System messages render centered — no avatar, no alignment.
    // Deleted messages stay on their original side as a faint, italic bubble.
    if (isDeleted) {
      return (
        <>
          {showDateSeparator && <DateSeparator label={dateLabel} />}
          <div data-msg-id={msg._id} className={`flex w-full px-1 ${isOwn ? "justify-end" : "justify-start"} ${!isSameGroupPrev || showDateSeparator ? "mt-2.5" : "mt-0.5"}`}>
            <div className={`inline-flex max-w-[85%] items-center gap-1.5 rounded-2xl border border-dashed border-line px-3 py-1.5 text-sm italic text-muted sm:max-w-[65%] ${isOwn ? "bg-primary/5" : "bg-surface-2/50"}`}>
              <Ban size={13} aria-hidden className="shrink-0 opacity-70" />
              This message was deleted
              <span className="ml-1 text-[11px] not-italic tabular-nums">
                {new Date(msg.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase()}
              </span>
            </div>
          </div>
        </>
      );
    }

    if (isSystemMsg) {
      return (
        <>
          {showDateSeparator && <DateSeparator label={dateLabel} />}
          <SystemBubble msg={msg} />
        </>
      );
    }

    const renderInner = () => {
      switch (msg.contentType) {
        case 'emoji':
          return <EmojiBubble msg={msg} />;
        case 'contact':
          return <ContactBubble msg={msg} isOwn={isOwn} />;
        case 'location':
          return <LocationBubble msg={msg} isOwn={isOwn} />;
        case 'image':
          return <ImageBubble msg={msg} isOwn={isOwn} />;
        case 'file':
          return <FileBubble msg={msg} isOwn={isOwn} />;
        case 'date':
          return <DateBubble msg={msg} isOwn={isOwn} />;
        case 'event':
          return <EventBubble msg={msg} isOwn={isOwn} />;
        case 'longtext':
          return (
            <LongTextBubble
              msg={msg}
              isOwn={isOwn}
              isSameGroupPrev={isSameGroupPrev}
              showDateSeparator={showDateSeparator}
              isFailed={isFailed}
              {...(onJumpToMessage ? { onJumpToMessage } : {})}
            />
          );
        case 'bot':
          return <BotBubble msg={msg} open={!!botOpen} isLatest={!!botIsLatest} onReply={onQuickReply} />;
        case 'text':
        default:
          return (
            <TextBubble
              msg={msg}
              isOwn={isOwn}
              isSameGroupPrev={isSameGroupPrev}
              showDateSeparator={showDateSeparator}
              isFailed={isFailed}
              {...(onJumpToMessage ? { onJumpToMessage } : {})}
            />
          );
      }
    };

    const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    const textFramed = (msg.contentType ?? 'text') === 'text' || !msg.contentType;
    const isImage = msg.contentType === 'image';
    const imageOverlay = isImage && !msg.text?.trim();
    const firstOfRun = !isSameGroupPrev || showDateSeparator;
    const lastOfRun = !isSameGroupNext;
    const isBot = msg.contentType === 'bot';
    const showAvatarCol = (!!isGroup || isBot) && !isOwn;
    const showName = (!!isGroup || isBot) && !isOwn && firstOfRun && !isEmoji;
    const jumboText = textFramed && isJumboEmoji(msg.text ?? '') && !msg.replyTo;

    const tickProps = {
      ...(msg.readCount !== undefined ? { readCount: msg.readCount } : {}),
      ...(msg.readByAll !== undefined ? { readByAll: msg.readByAll } : {}),
      isGroup: !!isGroup,
    };
    const metaInner = (onPrimary: boolean) => (
      <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-none tabular-nums ${
        onPrimary ? 'text-white/75' : 'text-muted'
      }`}>
        {time}
        {isOwn && <MessageStatus status={msg.deliveryStatus} isSending={isSending} isFailed={isFailed} onPrimary={onPrimary} {...tickProps} />}
      </span>
    );

    const copyText = () => {
      void copyToClipboard(msg.text).then((ok) => {
        if (!ok) { toast.error('Could not copy the text'); return; }
        toast.success('Copied');
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    };
    const canForward = !guest && !msg._status && msg.contentType !== 'longtext' && msg.contentType !== 'bot';
    const menuItems: MenuItem[] = [
      ...(onReply ? [{ label: 'Reply', icon: <Reply size={14} />, onSelect: () => onReply(msg) }] : []),
      ...(canForward ? [{ label: 'Forward', icon: <Forward size={14} />, onSelect: () => setForwardOpen(true) }] : []),
      ...(msg.text ? [{ label: 'Copy text', icon: <Copy size={14} />, onSelect: copyText }] : []),
      ...(isOwn && !guest && !msg._status ? [{ label: 'Info', icon: <Info size={14} />, onSelect: () => setInfoOpen(true) }] : []),
      ...(isOwn && onDelete ? [{ label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => onDelete(msg._id) }] : []),
    ];

    // Hover region is the whole ROW (`group/row`), and the toolbar is a
    // descendant positioned flush against the bubble with a transparent
    // padding bridge — moving the pointer bubble→toolbar never leaves the
    // hovered element. Showing is slightly delayed (no jitter); hiding is
    // delayed 250ms so a slow pointer still makes it.
    const toolbar = !isSending && (
      <div
        className={`absolute top-1/2 z-10 -translate-y-1/2 transition-opacity duration-100 ${
          actionsOpen || forwardOpen || reactPickerOpen
            ? 'opacity-100'
            : 'pointer-events-none opacity-0 delay-[250ms] group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-hover/row:delay-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100 group-focus-within/row:delay-0'
        } ${isOwn ? 'right-full pr-1.5' : 'left-full pl-1.5'}`}
      >
      <div role="toolbar" aria-label="Message actions" className="flex gap-0.5 rounded-full border border-line bg-surface p-0.5 shadow-md">
        {onReact && (
          <div className="relative flex items-center gap-0.5 border-r border-line pr-0.5" role="group" aria-label="React">
            {QUICK_REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={`React ${e}`}
                onClick={() => { setActionsOpen(false); onReact(msg, e); }}
                className="flex h-7 w-7 items-center justify-center rounded-full text-base leading-none transition-transform duration-100 hover:scale-110 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {e}
              </button>
            ))}
            <ToolbarButton label="More reactions" onClick={() => setReactPickerOpen((o) => !o)}>
              <Plus size={13} />
            </ToolbarButton>
            {reactPickerOpen && (
              <EmojiPicker
                onSelect={(emoji) => { onReact(msg, emoji); setReactPickerOpen(false); }}
                onClose={() => setReactPickerOpen(false)}
              />
            )}
          </div>
        )}
        {/* One ⋯ button holds every action (Reply, Forward, Copy, Info, Delete) — no duplicate quick buttons. */}
        {menuItems.length > 0 && (
          <Menu
            label="Message actions"
            align={isOwn ? 'end' : 'start'}
            items={menuItems}
            trigger={(p) => (
              <MoreButton {...p} onOpenChange={setActionsOpen} copied={copied} />
            )}
          />
        )}
      </div>
      </div>
    );

    // Long-press (touch) reveals the toolbar without hover.
    const startPress = (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      pressTimer.current = window.setTimeout(() => setActionsOpen(true), 450);
    };
    const cancelPress = () => {
      if (pressTimer.current) window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    };

    return (
      <>
        {showDateSeparator && <DateSeparator label={dateLabel} />}

        <motion.div
          data-msg-id={msg._id}
          // Entrance only for messages that just arrived (history pages,
          // conversation switches and virtualizer re-mounts stay static).
          initial={isFresh ? (isOwn ? { opacity: 0, scale: 0.96 } : { opacity: 0, y: 6 }) : false}
          animate={{
            opacity: isSending ? 0.7 : 1,
            y: 0,
            scale: 1,
            backgroundColor: flash ? 'rgba(139, 92, 246, 0.14)' : 'rgba(139, 92, 246, 0)',
          }}
          transition={{ duration: isOwn ? 0.14 : 0.16, ease: 'easeOut' }}
          style={{ transformOrigin: isOwn ? 'bottom right' : 'bottom left' }}
          // `w-full min-w-0` is load-bearing: the percentage max-width on the
          // inner column needs a definite-width parent.
          tabIndex={-1}
          className={`group/row flex w-full min-w-0 items-end gap-2 rounded-xl px-1 focus:outline-none ${isOwn ? 'flex-row-reverse' : 'flex-row'} ${
            firstOfRun ? 'mt-3.5' : textFramed && !jumboText ? 'mt-0.5' : 'mt-2'
          }`}
        >
          {showAvatarCol && (
            <div className="h-7 w-7 flex-shrink-0">
              {lastOfRun && (msg.senderAvatarUrl ? (
                <img src={msg.senderAvatarUrl} alt={msg.senderName} className="h-7 w-7 rounded-full object-cover" />
              ) : (
                <div className={`flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-xs font-bold ${senderColor(msg.senderId ?? msg.senderName)}`}>
                  {msg.senderName?.[0]?.toUpperCase() ?? '?'}
                </div>
              ))}
            </div>
          )}

          <div className={`flex min-w-0 max-w-[85%] flex-col sm:max-w-[65%] xl:max-w-[560px] ${isOwn ? 'items-end' : 'items-start'}`}>
            {showName && (
              <span className={`mb-0.5 flex items-center gap-1.5 px-3 text-xs font-semibold ${isBot ? "text-ink" : senderColor(msg.senderId ?? msg.senderName)}`}>
                {msg.senderName}
                {isBot && <span className="rounded bg-primary/10 px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-primary">Bot</span>}
              </span>
            )}

            <div
              className="group/bubble relative max-w-full"
              onPointerDown={startPress}
              onPointerUp={cancelPress}
              onPointerLeave={cancelPress}
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setActionsOpen(false); }}
            >
              {toolbar}

              {/* Non-text bubbles get the reply quote above; TextBubble embeds it. */}
              {msg.replyTo && !textFramed && !isEmoji && (
                <div className={`mb-1 rounded-xl px-2 py-1 ${isOwn ? 'bg-primary/15' : 'bg-surface-2'}`}>
                  <ReplyPreview
                    senderName={msg.replyTo.senderName}
                    text={msg.replyTo.text}
                    {...(onJumpToMessage && { onClick: () => onJumpToMessage(msg.replyTo!.messageId) })}
                  />
                </div>
              )}

              {msg.forwarded && (
                <p className={`mb-0.5 flex items-center gap-1 px-1 text-xs italic text-muted ${isOwn ? 'justify-end' : ''}`}>
                  <Forward size={11} aria-hidden /> Forwarded
                </p>
              )}
              {textFramed ? (
                <TextBubble
                  msg={msg}
                  isOwn={isOwn}
                  isSameGroupPrev={isSameGroupPrev}
                  showDateSeparator={showDateSeparator}
                  isFailed={isFailed}
                  meta={metaInner(isOwn && !jumboText)}
                  metaWidth={isOwn ? 'own' : 'other'}
                  {...(onJumpToMessage ? { onJumpToMessage } : {})}
                />
              ) : (
                <CardMetaContext.Provider value={CARD_TYPES.has(msg.contentType) ? metaInner(false) : null}>{renderInner()}</CardMetaContext.Provider>
              )}

              {imageOverlay && (
                <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-1 backdrop-blur-sm">
                  <span className="inline-flex items-center gap-1 text-[11px] leading-none tabular-nums text-white">
                    {time}
                    {isOwn && <MessageStatus status={msg.deliveryStatus} isSending={isSending} isFailed={isFailed} onPrimary {...tickProps} />}
                  </span>
                </span>
              )}
            </div>

            {/* Meta below for card/media bubbles that do not host it inline. */}
            {!textFramed && !imageOverlay && !CARD_TYPES.has(msg.contentType) && (lastOfRun || isOwn || isEmoji) && (
              <div className="mt-0.5 px-1">{metaInner(false)}</div>
            )}

            {isFailed && (
              <div className="mt-1 flex items-center gap-1.5 px-1 text-xs">
                <span className="font-medium text-red-500">Not sent</span>
                {onRetry && (
                  <button
                    type="button"
                    onClick={() => onRetry(msg._id)}
                    className="inline-flex items-center gap-0.5 font-semibold text-red-500 underline-offset-2 hover:underline"
                    aria-label="Retry sending this message"
                  >
                    <RotateCw size={11} /> Retry
                  </button>
                )}
              </div>
            )}
          </div>
        </motion.div>
        {forwardOpen && <ForwardModal msg={msg} open={forwardOpen} onClose={() => setForwardOpen(false)} />}
        {infoOpen && <MessageInfoDrawer msg={msg} isGroup={!!isGroup} open={infoOpen} onClose={() => setInfoOpen(false)} />}
      </>
    );
  },
);

MessageBubble.displayName = 'MessageBubble';

const SENDER_COLORS = ['text-accent-blue', 'text-accent-pink', 'text-accent-purple', 'text-emerald-500', 'text-amber-500', 'text-sky-500', 'text-rose-500', 'text-teal-500'];
/** Stable per-user colour for names/initials in group chats. */
const senderColor = (key: string | null | undefined): string => {
  const s = key ?? '';
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return SENDER_COLORS[Math.abs(h) % SENDER_COLORS.length] ?? 'text-accent-blue';
};

const ToolbarButton: React.FC<{ label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }> = ({ label, onClick, danger, children }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    className={`flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
      danger ? 'hover:bg-red-500/10 hover:text-red-500' : 'hover:bg-surface-2 hover:text-ink'
    }`}
  >
    {children}
  </button>
);

/**
 * The ⋯ trigger. Reports open/close so the toolbar stays visible while its
 * menu is open (the menu renders in a portal, outside the hovered row), and
 * briefly shows a tick after "Copy text".
 */
const MoreButton: React.FC<{
  onClick: () => void;
  'aria-expanded': boolean;
  'aria-haspopup': 'menu';
  onOpenChange: (open: boolean) => void;
  copied: boolean;
}> = ({ onOpenChange, copied, ...p }) => {
  const expanded = p['aria-expanded'];
  useEffect(() => { onOpenChange(expanded); }, [expanded, onOpenChange]);
  return (
    <button
      type="button"
      {...p}
      title="More"
      aria-label="Message actions"
      className="flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {copied ? <Check size={14} className="text-emerald-500" /> : <MoreHorizontal size={14} />}
    </button>
  );
};

const DateSeparator: React.FC<{ label: string }> = ({ label }) => (
  <div className="my-4 flex justify-center">
    <span className="rounded-full border border-line bg-surface/90 px-3 py-1 text-[11px] font-semibold text-muted shadow-sm backdrop-blur">
      {label}
    </span>
  </div>
);
