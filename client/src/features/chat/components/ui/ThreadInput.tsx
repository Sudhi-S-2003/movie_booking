import React, { useRef, useEffect, useImperativeHandle, forwardRef, useCallback } from 'react';
import { EMOTICONS } from './emoji/emojiData.js';

interface ThreadInputProps {
  value: string;
  onChange: (val: string) => void;
  onSend: () => void;
  placeholder: string;
  disabled?: boolean;
  /** Called with the ":query" before the caret (2+ chars) or null when there is none. */
  onShortcodeQuery?: (query: string | null) => void;
  /** Lets an open suggestion list consume navigation keys first. Return true if handled. */
  onSuggestionKey?: (e: React.KeyboardEvent<HTMLDivElement>) => boolean;
  /** Convert ":)" etc. to emoji when followed by a space (Backspace right after undoes). */
  convertEmoticons?: boolean;
  /** On-screen keyboard hint (bot questions). */
  inputMode?: 'text' | 'numeric' | 'email' | 'tel';
}

export interface ThreadInputHandle {
  focus: () => void;
  /** Inserts at the last caret position (survives focus moving to a picker). */
  insertText: (text: string) => void;
  /** Replaces the ":query" before the caret with `text` + a space. */
  replaceShortcode: (text: string) => void;
  clear: () => void;
}

const SHORTCODE_RE = /(?:^|\s):([a-z0-9_+-]{2,30})$/i;

/** Text from the start of the editable to the caret. */
const textBeforeCaret = (el: HTMLElement, range: Range): string => {
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString();
};

/**
 * contentEditable composer input: auto-grows, plain-text paste/drop, caret
 * memory for inserts from popovers, shortcode autocomplete hooks, and
 * optional emoticon conversion.
 */
export const ThreadInput = forwardRef<ThreadInputHandle, ThreadInputProps>(
  ({ value, onChange, onSend, placeholder, disabled, onShortcodeQuery, onSuggestionKey, convertEmoticons = true, inputMode = 'text' }, ref) => {
    const innerRef = useRef<HTMLDivElement>(null);
    const savedRange = useRef<Range | null>(null);
    const lastConversion = useRef<{ from: string; to: string } | null>(null);

    // Sync state to DOM if it's different (e.g. after a clear or external update)
    useEffect(() => {
      if (innerRef.current && innerRef.current.innerText !== value && value === '') {
        innerRef.current.innerText = '';
        savedRange.current = null;
      }
    }, [value]);

    // Remember the caret whenever the selection is inside the input.
    useEffect(() => {
      const onSel = () => {
        const el = innerRef.current;
        const sel = window.getSelection();
        if (!el || !sel || sel.rangeCount === 0) return;
        const r = sel.getRangeAt(0);
        if (el.contains(r.startContainer)) savedRange.current = r.cloneRange();
      };
      document.addEventListener('selectionchange', onSel);
      return () => document.removeEventListener('selectionchange', onSel);
    }, []);

    /** Restore focus + caret (end of input if none saved) and return the live range. */
    const restoreRange = (): Range | null => {
      const el = innerRef.current;
      if (!el) return null;
      // preventScroll: focusing must not scroll the host page when embedded in an iframe.
      el.focus({ preventScroll: true });
      const sel = window.getSelection();
      if (!sel) return null;
      let r = savedRange.current;
      if (!r || !el.contains(r.startContainer)) {
        r = document.createRange();
        r.selectNodeContents(el);
        r.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(r);
      return r;
    };

    const insertAtRange = (range: Range, text: string) => {
      const el = innerRef.current;
      const sel = window.getSelection();
      if (!el || !sel) return;
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);
      range.setStartAfter(node);
      range.setEndAfter(node);
      sel.removeAllRanges();
      sel.addRange(range);
      savedRange.current = range.cloneRange();
      onChange(el.innerText);
    };

    /** Delete `count` characters before the caret (within the caret's text node). */
    const deleteBefore = (range: Range, count: number): Range | null => {
      if (range.startContainer.nodeType !== Node.TEXT_NODE || range.startOffset < count) return null;
      const r = range.cloneRange();
      r.setStart(range.startContainer, range.startOffset - count);
      return r;
    };

    const detectShortcode = useCallback(() => {
      if (!onShortcodeQuery) return;
      const el = innerRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return onShortcodeQuery(null);
      const m = textBeforeCaret(el, sel.getRangeAt(0)).match(SHORTCODE_RE);
      onShortcodeQuery(m?.[1] ?? null);
    }, [onShortcodeQuery]);

    useImperativeHandle(ref, () => ({
      focus: () => { restoreRange(); },
      clear: () => {
        if (innerRef.current) innerRef.current.innerText = '';
        savedRange.current = null;
        onChange('');
      },
      insertText: (text: string) => {
        const r = restoreRange();
        if (r) insertAtRange(r, text);
      },
      replaceShortcode: (text: string) => {
        const el = innerRef.current;
        const r = restoreRange();
        if (!el || !r) return;
        const m = textBeforeCaret(el, r).match(SHORTCODE_RE);
        const del = m ? deleteBefore(r, m[1]!.length + 1) : null;
        insertAtRange(del ?? r, `${text} `);
        onShortcodeQuery?.(null);
      },
    }));

    const handleInput = useCallback(
      (e: React.FormEvent<HTMLDivElement>) => {
        onChange(e.currentTarget.innerText);
        detectShortcode();
      },
      [onChange, detectShortcode],
    );

    /** Paste as plain text only (no foreign HTML styling). */
    const handlePaste = useCallback(
      (e: React.ClipboardEvent<HTMLDivElement>) => {
        e.preventDefault();
        const text = e.clipboardData.getData('text/plain');
        if (!text) return;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return;
        insertAtRange(selection.getRangeAt(0), text);
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [onChange],
    );

    /** Block rich-text drops for the same reason. */
    const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
      if (e.dataTransfer.types.includes('text/html')) e.preventDefault();
    }, []);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (onSuggestionKey?.(e)) return;

      const el = innerRef.current;
      const sel = window.getSelection();
      const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;

      // Backspace right after an emoticon conversion restores the emoticon.
      if (e.key === 'Backspace' && lastConversion.current && range && sel?.isCollapsed) {
        const { from, to } = lastConversion.current;
        const del = deleteBefore(range, to.length + 1);
        lastConversion.current = null;
        if (del && del.toString() === `${to} `) {
          e.preventDefault();
          insertAtRange(del, from);
          return;
        }
      }
      if (e.key !== 'Backspace' && e.key !== 'Shift') lastConversion.current = null;

      // Space after an emoticon converts it.
      if (convertEmoticons && e.key === ' ' && el && range && sel?.isCollapsed) {
        const before = textBeforeCaret(el, range);
        const m = before.match(/(?:^|\s)(\S{2,3})$/);
        const emo = m ? EMOTICONS[m[1]!] : undefined;
        if (m && emo) {
          const del = deleteBefore(range, m[1]!.length);
          if (del) {
            e.preventDefault();
            insertAtRange(del, `${emo} `);
            lastConversion.current = { from: m[1]!, to: emo };
            return;
          }
        }
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        onSend();
      }
    };

    return (
      <div className="relative flex-1 min-w-0">
        {!value && <div className="absolute top-2.5 left-4 text-muted text-sm pointer-events-none select-none">{placeholder}</div>}
        <div
          ref={innerRef}
          contentEditable={!disabled}
          inputMode={inputMode}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => { if (e.key.startsWith('Arrow')) detectShortcode(); }}
          onClick={detectShortcode}
          onBlur={() => window.setTimeout(() => onShortcodeQuery?.(null), 150)}
          onPaste={handlePaste}
          onDrop={handleDrop}
          role="textbox"
          aria-multiline="true"
          aria-label={placeholder}
          className={`w-full px-4 py-2.5 bg-surface-2 border border-line rounded-ui text-sm text-ink outline-none focus:border-primary transition-colors leading-relaxed min-h-[40px] max-h-[150px] overflow-y-auto custom-scrollbar whitespace-pre-wrap break-words ${
            disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-text'
          }`}
        />
      </div>
    );
  },
);

ThreadInput.displayName = 'ThreadInput';
