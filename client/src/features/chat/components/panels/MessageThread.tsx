import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown } from 'lucide-react';
import { MessageBubble, PaginationShimmer, TypingIndicator } from '../ui/index.js';
import type { UseChatScrollReturn } from '../hooks/useChatScroll.js';
import type { ChatMessage } from '../types.js';
import { useChat } from '../context/ChatContext.js';
import { isBotOpen } from '../ui/bubbles/bot/questionHint.js';
import { toast } from '../../../../utils/toast.js';
import { useChatPagination } from '../hooks/useChatPagination.js';
import { useChatReadReceipts } from '../hooks/useReadReceipts.js';

interface MessageThreadProps {
  messages: ChatMessage[];
  initialLoading: boolean;
  hasBefore: boolean;
  hasAfter: boolean;
  beforeCursor: string | null;
  afterCursor: string | null;
  conversationId: string;
  currentUserId?: string;
  lastReadMessageId?: string | null;
  typingUsers: Array<{ userId: string; name: string }>;
  scroll: UseChatScrollReturn;
  onLoadBefore: (cursor: string) => Promise<void>;
  onLoadAfter: (cursor: string) => Promise<void>;
  onReply: (msg: ChatMessage) => void;
  onDelete: (messageId: string) => void;
  onRetry: (messageId: string) => Promise<void>;
  onJumpToMessage: (messageId: string) => Promise<void>;
  guestSession?: { signature: string; expiresAt: string; name: string };
}

/**
 * Virtualized message list.
 *
 * Uses `@tanstack/react-virtual` so only the messages actually in the
 * viewport (+ a small overscan band) are mounted at any given time. A
 * conversation with 1M messages still only renders ~20–40 DOM bubbles.
 *
 * Heights are measured dynamically via `measureElement`, so variable-
 * height bubbles (multi-line text, replies, date separators) stay correct
 * without a fixed row height.
 *
 * Pagination sentinels, typing indicator, and the end-ref anchor live
 * OUTSIDE the virtualized block — they're always in the DOM so their
 * IntersectionObservers fire on scroll past boundaries.
 */
export const MessageThread = memo(
  ({
    messages,
    initialLoading,
    hasBefore,
    hasAfter,
    beforeCursor,
    afterCursor,
    conversationId,
    currentUserId,
    lastReadMessageId,
    typingUsers,
    scroll,
    onLoadBefore,
    onLoadAfter,
    onReply,
    onDelete,
    onRetry,
    onJumpToMessage,
    guestSession,
  }: MessageThreadProps) => {
    // ── IntersectionObserver pagination (bidirectional) ────────────────────────
    const { selectedConversation, sendQuickReply } = useChat();
    const isGroup = selectedConversation?.type === 'group';
    const { loadingBefore, loadingAfter } = useChatPagination({
      conversationId,
      ready: !initialLoading,
      hasBefore,
      hasAfter,
      beforeCursor,
      afterCursor,
      loadBefore: async (cursor) => {
        scroll.saveAnchor();
        await onLoadBefore(cursor);
        scroll.restoreAnchor();
      },
      loadAfter: onLoadAfter,
      containerRef: scroll.containerRef,
      topSentinelRef: scroll.topSentinelRef,
      bottomSentinelRef: scroll.bottomSentinelRef,
    });

    // ── Precompute grouping data (pure derivation of messages) ────────────────
    const groupedMessages = useMemo(
      () => buildGroupedMessages(messages, currentUserId, lastReadMessageId),
      [messages, currentUserId, lastReadMessageId],
    );

    // ── Virtualizer ────────────────────────────────────────────────────────────
    const virtualizer = useVirtualizer({
      count: groupedMessages.length,
      getScrollElement: () => scroll.containerRef.current,
      estimateSize: () => 72, // rough bubble height; measureElement refines
      overscan: 8, // render 8 extra items above/below viewport
      // Keyed so measurements survive list shifts on prepend/append.
      getItemKey: (index) => groupedMessages[index]?.msg._id ?? String(index),
    });

    const virtualItems = virtualizer.getVirtualItems();
    const totalSize = virtualizer.getTotalSize();

    // ── Jump to a quoted message ──────────────────────────────────────────────
    // Rows are virtualized, so the target may not be in the DOM: scroll the
    // virtualizer to its index first, then let the context scroll/flash the
    // element. Outside the loaded window → context loads around it, and the
    // effect below finishes the scroll once it lands.
    const pendingJump = useRef<string | null>(null);
    const jumpToIndex = useCallback((id: string): boolean => {
      const idx = groupedMessages.findIndex((r) => r.msg._id === id);
      if (idx < 0) return false;
      virtualizer.scrollToIndex(idx, { align: 'center' });
      requestAnimationFrame(() => requestAnimationFrame(() => { void onJumpToMessage(id); }));
      return true;
    }, [groupedMessages, virtualizer, onJumpToMessage]);

    const handleJump = useCallback((id: string) => {
      if (!id) return;
      if (jumpToIndex(id)) return;
      pendingJump.current = id;
      Promise.resolve(onJumpToMessage(id))
        .catch(() => undefined)
        .finally(() => {
          window.setTimeout(() => {
            if (pendingJump.current === id) {
              pendingJump.current = null;
              toast.info('Original message is no longer available');
            }
          }, 1500);
        });
    }, [jumpToIndex, onJumpToMessage]);

    useEffect(() => {
      const id = pendingJump.current;
      if (id && groupedMessages.some((r) => r.msg._id === id)) {
        pendingJump.current = null;
        jumpToIndex(id);
      }
    }, [groupedMessages, jumpToIndex]);

    // Replying to a bot quotes only its first text block (not the numbered fallback).
    const handleReply = useCallback((m: ChatMessage) => {
      if (m.contentType === 'bot' && m.bot) {
        const first = m.bot.blocks.find((b) => b.type === 'text');
        const text = (first && first.type === 'text' ? first.text : m.text).trim().slice(0, 200);
        onReply({ ...m, text });
        return;
      }
      onReply(m);
    }, [onReply]);

    // Observe mounted message rows and POST read-receipts for the ones that
    // cross the visibility threshold. Only the subset actually visible gets
    // reported — this is what makes 10K-unread conversations behave correctly.
    useChatReadReceipts(scroll.containerRef, conversationId, currentUserId, messages, guestSession);

    // ── Floating day indicator ────────────────────────────────────────────────
    // Rows are virtualized (absolutely positioned) so sticky separators can't
    // work; instead show the topmost visible row's day while scrolling, then
    // fade out after a short idle.
    const [floatingDay, setFloatingDay] = useState<{ label: string; visible: boolean }>({ label: '', visible: false });
    const groupedRef = useRef(groupedMessages);
    groupedRef.current = groupedMessages;
    useEffect(() => {
      const el = scroll.containerRef.current;
      if (!el) return;
      let hideTimer: number | undefined;
      let raf = 0;
      const onScroll = () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const top = el.getBoundingClientRect().top + 8;
          let idx = -1;
          el.querySelectorAll<HTMLElement>('[data-index]').forEach((r) => {
            if (r.getBoundingClientRect().bottom > top) {
              const i = Number(r.dataset['index']);
              if (idx === -1 || i < idx) idx = i;
            }
          });
          const row = idx >= 0 ? groupedRef.current[idx] : undefined;
          if (!row) return;
          setFloatingDay({ label: row.dateLabel, visible: true });
          window.clearTimeout(hideTimer);
          hideTimer = window.setTimeout(() => setFloatingDay((s) => ({ ...s, visible: false })), 1200);
        });
      };
      el.addEventListener('scroll', onScroll, { passive: true });
      return () => {
        el.removeEventListener('scroll', onScroll);
        window.clearTimeout(hideTimer);
        if (raf) cancelAnimationFrame(raf);
      };
    }, [scroll.containerRef, initialLoading]);
// ── Floating day indicator ────────────────────────────────────────────────    // Rows are virtualized (absolutely positioned) so sticky separators can't    // work; instead show the topmost visible row's day while scrolling.    const [floatingDay, setFloatingDay] = useState<{ label: string; visible: boolean }>({ label: '', visible: false });    const groupedRef = useRef(groupedMessages);    groupedRef.current = groupedMessages;    useEffect(() => {      const el = scroll.containerRef.current;      if (!el) return;      let hideTimer: number | undefined;      let raf = 0;      const onScroll = () => {        if (raf) return;        raf = requestAnimationFrame(() => {          raf = 0;          const top = el.getBoundingClientRect().top + 8;          const rows = el.querySelectorAll<HTMLElement>('[data-index]');          let idx = -1;          for (const r of rows) {            if (r.getBoundingClientRect().bottom > top) {              const i = Number(r.dataset['index']);              if (idx === -1 || i < idx) idx = i;            }          }          const row = idx >= 0 ? groupedRef.current[idx] : undefined;          if (!row) return;          setFloatingDay({ label: row.dateLabel, visible: true });          window.clearTimeout(hideTimer);          hideTimer = window.setTimeout(() => setFloatingDay((s) => ({ ...s, visible: false })), 1200);        });      };      el.addEventListener('scroll', onScroll, { passive: true });      return () => {        el.removeEventListener('scroll', onScroll);        window.clearTimeout(hideTimer);        if (raf) cancelAnimationFrame(raf);      };    }, [scroll.containerRef, initialLoading]);

    // ── Loading state ─────────────────────────────────────────────────────────
    if (initialLoading) {
      return (
        <div className="flex flex-1 min-h-0 flex-col justify-end gap-3 overflow-hidden px-3 py-4 sm:px-6" aria-busy="true" aria-label="Loading messages">
          {[
            { own: false, w: "w-48" }, { own: false, w: "w-64" }, { own: true, w: "w-40" },
            { own: false, w: "w-56" }, { own: true, w: "w-72" }, { own: true, w: "w-32" },
          ].map((s, i) => (
            <div key={i} className={`flex items-end gap-2 ${s.own ? "flex-row-reverse" : ""}`}>
              <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-surface-2" />
              <div className={`h-9 max-w-[70%] ${s.w} animate-pulse rounded-2xl ${s.own ? "bg-primary/20" : "bg-surface-2"}`} />
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="relative flex-1 min-h-0 min-w-0 overflow-x-hidden">
        <div aria-hidden className={`pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-full border border-line bg-surface/90 px-3 py-1 text-[11px] font-semibold text-muted shadow-sm backdrop-blur transition-opacity duration-300 ${floatingDay.visible && floatingDay.label ? 'opacity-100' : 'opacity-0'}`}>{floatingDay.label}</div>
        <div ref={scroll.containerRef} className="h-full overflow-y-auto overflow-x-hidden custom-scrollbar px-2 sm:px-3 md:px-4 py-2">
          {/* Top sentinel — drives older-messages pagination. Kept outside the
            virtualized block so its IntersectionObserver is never detached. */}
          <div ref={scroll.topSentinelRef} className="h-1" />

          {loadingBefore && hasBefore && <PaginationShimmer label="Loading older messages" />}

          {/* Virtualized area.
            The outer div's height reflects the total virtual content so the
            scrollbar is correctly sized; inner absolutely-positioned items
            are translated to their computed offsets. */}
          <div
            style={{
              height: `${totalSize}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualItems.map((vi) => {
              const row = groupedMessages[vi.index];
              if (!row) return null;
              const { msg, isOwn, isSameGroupPrev, isSameGroupNext, showDateSeparator, dateLabel, showUnreadDivider } = row;

              return (
                <div
                  key={vi.key}
                  data-index={vi.index}
                  data-msg-id={msg._id}
                  ref={virtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vi.start}px)`,
                  }}
                >
                  {showUnreadDivider && <UnreadDivider />}
                  <MessageBubble
                    msg={msg}
                    isOwn={isOwn}
                    isSameGroupPrev={isSameGroupPrev}
                    isSameGroupNext={isSameGroupNext}
                    showDateSeparator={showDateSeparator}
                    dateLabel={dateLabel}
                    isHighlighted={scroll.highlightedId === msg._id}
                    onReply={handleReply}
                    onDelete={onDelete}
                    onRetry={(id) => void onRetry(id)}
                    onJumpToMessage={handleJump}
                    isGroup={isGroup}
                    guest={!!guestSession}
                    botOpen={row.botOpen}
                    botIsLatest={row.botIsLatest}
                    onQuickReply={(label) => void sendQuickReply(label)}
                  />
                </div>
              );
            })}
          </div>

          <TypingIndicator users={typingUsers} />

          {loadingAfter && hasAfter && <PaginationShimmer label="Loading newer messages" />}

          {/* Bottom sentinel + end anchor — also outside the virtualized block. */}
          <div ref={scroll.bottomSentinelRef} className="h-1" />
          <div ref={scroll.endRef} />
        </div>

        {/* Scroll-to-bottom FAB */}
        {scroll.showScrollBtn && (
          <button
            onClick={() => scroll.scrollToBottom(true)}
            className="absolute bottom-4 right-4 z-10 w-9 h-9 rounded-full
 bg-surface-2 backdrop-blur-md border border-line
 flex items-center justify-center text-muted
 hover:bg-surface-2 hover:text-white transition-all
 shadow-lg shadow-black/30"
            title="Scroll to bottom"
          >
            <ArrowDown size={16} />
          </button>
        )}
      </div>
    );
  },
);

MessageThread.displayName = 'MessageThread';

// ── Helpers ──────────────────────────────────────────────────────────────────

interface GroupedRow {
  msg: ChatMessage;
  isOwn: boolean;
  isSameGroupPrev: boolean;
  isSameGroupNext: boolean;
  showDateSeparator: boolean;
  dateLabel: string;
  showUnreadDivider: boolean;
  botOpen: boolean;
  botIsLatest: boolean;
}

/**
 * Precompute the static-per-render metadata each row needs — pulled out of
 * the component so React.memo skips re-grouping when props are unchanged.
 */
function buildGroupedMessages(
  messages: ChatMessage[],
  currentUserId: string | undefined,
  lastReadMessageId: string | null | undefined,
): GroupedRow[] {
  // Defensive bot rule: a newer human message means the prompt was answered.
  let lastHumanIdx = -1;
  let lastBotIdx = -1;
  messages.forEach((m, i) => {
    if (m.contentType === 'bot') lastBotIdx = i;
    else if (m.senderId && !m.isSystem && m.contentType !== 'system') lastHumanIdx = i;
  });
  return messages.map((msg, i) => {
    const prev = i > 0 ? messages[i - 1] : undefined;
    const next = i < messages.length - 1 ? messages[i + 1] : undefined;

    const isOwn = msg.isYou ?? (currentUserId ? msg.senderId === currentUserId : false);
    const prevOwn = prev ? (prev.isYou ?? (currentUserId ? prev.senderId === currentUserId : false)) : null;
    const nextOwn = next ? (next.isYou ?? (currentUserId ? next.senderId === currentUserId : false)) : null;

    const GROUP_MS = 5 * 60 * 1000;
    const t = new Date(msg.createdAt).getTime();
    const isNotice = (m?: ChatMessage) => !!m && (m.isSystem || m.contentType === 'system');
    const sameDay = (m?: ChatMessage) => !!m && new Date(m.createdAt).toDateString() === new Date(msg.createdAt).toDateString();
    const isSameGroupPrev = prevOwn === isOwn && prev?.senderId === msg.senderId && !isNotice(prev) && !isNotice(msg) && sameDay(prev) && t - new Date(prev!.createdAt).getTime() < GROUP_MS;
    const isSameGroupNext = nextOwn === isOwn && next?.senderId === msg.senderId && !isNotice(next) && !isNotice(msg) && sameDay(next) && new Date(next!.createdAt).getTime() - t < GROUP_MS;

    const msgDate = new Date(msg.createdAt).toDateString();
    const prevDate = prev ? new Date(prev.createdAt).toDateString() : null;
    const showDateSeparator = msgDate !== prevDate;

    const dateLabel = formatDateLabel(msg.createdAt);

    const showUnreadDivider = !!lastReadMessageId && prev?._id === lastReadMessageId && msg._id !== lastReadMessageId;

    const botOpen = msg.contentType === 'bot' && isBotOpen(msg.bot, lastHumanIdx > i);
    const botIsLatest = lastBotIdx === i;

    return { msg, isOwn, isSameGroupPrev, isSameGroupNext, showDateSeparator, dateLabel, showUnreadDivider, botOpen, botIsLatest };
  });
}

function formatDateLabel(dateStr: string): string {
  const date = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

// ── Unread Messages Divider ──────────────────────────────────────────────────

const UnreadDivider: React.FC = () => (
  <div className="flex items-center gap-3 my-4">
    <div className="flex-1 h-px bg-accent-blue/40" />
    <span className="text-xs font-bold text-accent-blue px-3 py-1">Unread messages</span>
    <div className="flex-1 h-px bg-accent-blue/40" />
  </div>
);
