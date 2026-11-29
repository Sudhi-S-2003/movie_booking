import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const NEAR_BOTTOM_PX = 120;
const SHOW_FAB_PX    = 220;
const HIGHLIGHT_MS   = 1800;

export interface UseChatScrollReturn {
  containerRef:       React.RefObject<HTMLDivElement | null>;
  endRef:             React.RefObject<HTMLDivElement | null>;
  topSentinelRef:     React.RefObject<HTMLDivElement | null>;
  bottomSentinelRef:  React.RefObject<HTMLDivElement | null>;
  showScrollBtn:      boolean;
  highlightedId:      string | null;
  nearBottomRef:      React.MutableRefObject<boolean>;
  scrollToBottom:     (smooth?: boolean) => void;
  restoreAnchor:      () => void;
  saveAnchor:         () => void;
  scrollToMessageEl:  (messageId: string, smooth?: boolean) => boolean;
}

/**
 * Manages scroll position, anchor restoration, and scroll-to-bottom FAB
 * for the chat message container — mirrors useChatScroll from support node.
 */
export function useChatScroll(conversationId: string | null): UseChatScrollReturn {
  const containerRef      = useRef<HTMLDivElement>(null);
  const endRef            = useRef<HTMLDivElement>(null);
  const topSentinelRef    = useRef<HTMLDivElement>(null);
  const bottomSentinelRef = useRef<HTMLDivElement>(null);

  const nearBottomRef     = useRef(true);
  const anchorRef         = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  // Track scroll position (throttled via rAF)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        nearBottomRef.current = distFromBottom < NEAR_BOTTOM_PX;
        setShowScrollBtn(distFromBottom > SHOW_FAB_PX);
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [conversationId]);

  // Cleanup highlight timer
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, [conversationId]);

  // Scroll only the message list. scrollIntoView would also scroll every
  // scrollable ancestor, including the host page when the chat is embedded in
  // an iframe (a website's contact page jumped on every send).
  const scrollToBottom = useCallback((smooth = true) => {
    const box = containerRef.current;
    if (!box) return;
    box.scrollTo({ top: box.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  /** Save the current scrollHeight so we can restore after a prepend. */
  const saveAnchor = useCallback(() => {
    const el = containerRef.current;
    if (el) anchorRef.current = el.scrollHeight;
  }, []);

  /** After prepend: adjust scrollTop by the height delta to keep the view steady. */
  const restoreAnchor = useCallback(() => {
    const el = containerRef.current;
    const prev = anchorRef.current;
    if (!el || prev == null) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const delta = el.scrollHeight - prev;
        if (delta > 0) el.scrollTop = el.scrollTop + delta;
        anchorRef.current = null;
      });
    });
  }, []);

  const flashHighlight = useCallback((messageId: string) => {
    setHighlightedId(messageId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId(null);
      highlightTimerRef.current = null;
    }, HIGHLIGHT_MS);
  }, []);

  const scrollToMessageEl = useCallback(
    (messageId: string, smooth = true): boolean => {
      const box = containerRef.current;
      const el = box?.querySelector<HTMLElement>(`[data-msg-id="${messageId}"]`);
      if (!box || !el) return false;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          // Centre the message inside the list only (see scrollToBottom).
          const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
          box.scrollTo({ top: offset - box.clientHeight / 2 + el.offsetHeight / 2, behavior: smooth ? 'smooth' : 'auto' });
          flashHighlight(messageId);
        });
      });
      return true;
    },
    [flashHighlight],
  );

  return useMemo(() => ({
    containerRef,
    endRef,
    topSentinelRef,
    bottomSentinelRef,
    showScrollBtn,
    highlightedId,
    nearBottomRef,
    scrollToBottom,
    saveAnchor,
    restoreAnchor,
    scrollToMessageEl,
  }), [showScrollBtn, highlightedId, scrollToBottom, saveAnchor, restoreAnchor, scrollToMessageEl]);
}
