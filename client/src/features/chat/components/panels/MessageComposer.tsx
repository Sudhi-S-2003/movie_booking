import React, { memo, useState, useCallback, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Send, X, Plus, Smile, Zap, User, MapPin, Image as ImageIcon, Calendar, CalendarPlus } from 'lucide-react';
import { ReplyPreview, EmojiPicker, QuickSuggestions, ThreadInput } from '../ui/index.js';
import type { ThreadInputHandle } from '../ui/ThreadInput.js';
import { ShareContactModal } from './composerAttachments/ShareContactModal.js';
import { ShareLocationModal } from './composerAttachments/ShareLocationModal.js';
import { ShareDateModal } from './composerAttachments/ShareDateModal.js';
import { CreateEventModal } from './composerAttachments/CreateEventModal.js';
import type { ChatMessage, ChatContactPayload, ChatLocationPayload, ChatDatePayload, ChatEventPayload } from '../types.js';
import type { SendMessagePayload } from '../context/ChatContext.js';
import { useChat } from '../context/ChatContext.js';
import { useShortcodeSuggestions } from '../ui/emoji/useShortcodeSuggestions.js';
import { nativeFor, getSkinTone } from '../ui/emoji/emojiData.js';
import type { QuestionHint } from '../ui/bubbles/bot/questionHint.js';
import { toast } from '../../../../utils/toast.js';
import { CHAT_MAX_CHARS } from '../context/ChatContext.js';

interface MessageComposerProps {
  replyingTo: ChatMessage | null;
  onClearReply: () => void;
  onSend: (payload: SendMessagePayload | string, replyTo?: ChatMessage) => Promise<void>;
  onTyping: () => void;
  onStopTyping: () => void;
  disabled?: boolean;
  placeholder?: string;
  /** Open bot question: adapts placeholder, keyboard and (for dates) offers a picker. */
  questionHint?: QuestionHint | null;
}

export const MessageComposer = memo(
  ({ replyingTo, onClearReply, onSend, onTyping, onStopTyping, disabled, placeholder: placeholderProp = 'Write a message…', questionHint }: MessageComposerProps) => {
    const [text, setText] = useState('');
    const placeholder = !disabled && questionHint ? questionHint.placeholder : placeholderProp;
    const [sending, setSending] = useState(false);
    const [showEmoji, setShowEmoji] = useState(false);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [showAttachMenu, setShowAttachMenu] = useState(false);
    const [showContactModal, setShowContactModal] = useState(false);
    const [showLocationModal, setShowLocationModal] = useState(false);
    const [showDateModal, setShowDateModal] = useState(false);
    const [showEventModal, setShowEventModal] = useState(false);
    const inputRef = useRef<ThreadInputHandle>(null);
    const { currentUserId } = useChat();
    const shortcode = useShortcodeSuggestions((native) => inputRef.current?.replaceShortcode(native), currentUserId);
    const attachMenuRef = useRef<HTMLDivElement | null>(null);
    const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const handleChange = useCallback(
      (val: string) => {
        setText(val);
        onTyping();
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(onStopTyping, 2000);
      },
      [onTyping, onStopTyping],
    );

    useEffect(() => {
      if (replyingTo) inputRef.current?.focus();
    }, [replyingTo]);

    // Click-outside for attachments menu
    useEffect(() => {
      if (!showAttachMenu) return;
      const onClick = (e: MouseEvent) => {
        if (!attachMenuRef.current?.contains(e.target as Node)) setShowAttachMenu(false);
      };
      window.addEventListener('mousedown', onClick);
      return () => window.removeEventListener('mousedown', onClick);
    }, [showAttachMenu]);

    const handleInsertText = useCallback((insertion: string) => {
      inputRef.current?.insertText(insertion);
    }, []);

    const toggleEmoji = useCallback(() => {
      setShowEmoji((prev) => !prev);
      setShowSuggestions(false);
      setShowAttachMenu(false);
    }, []);

    const toggleSuggestions = useCallback(() => {
      setShowSuggestions((prev) => !prev);
      setShowEmoji(false);
      setShowAttachMenu(false);
    }, []);

    const toggleAttach = useCallback(() => {
      setShowAttachMenu((prev) => !prev);
      setShowEmoji(false);
      setShowSuggestions(false);
    }, []);

    const handleSend = useCallback(async () => {
      const trimmed = text.trim();
      if (!trimmed || sending || disabled) return;
      // Same cap as the server: say so up front instead of failing mid-upload.
      if (trimmed.length > CHAT_MAX_CHARS) {
        toast.error(`Messages can be up to ${CHAT_MAX_CHARS.toLocaleString('en-IN')} characters. This one has ${trimmed.length.toLocaleString('en-IN')}.`);
        return;
      }

      setSending(true);
      try {
        await onSend({ kind: 'text', text: trimmed }, replyingTo ?? undefined);
        setText('');
        inputRef.current?.clear();
      } finally {
        setSending(false);
        inputRef.current?.focus();
      }
    }, [text, sending, disabled, onSend, replyingTo]);

    const handleSubmitContact = useCallback(
      async (contact: ChatContactPayload) => {
        await onSend({ kind: 'contact', contact }, replyingTo ?? undefined);
      },
      [onSend, replyingTo],
    );

    const handleSubmitLocation = useCallback(
      async (location: ChatLocationPayload) => {
        await onSend({ kind: 'location', location }, replyingTo ?? undefined);
      },
      [onSend, replyingTo],
    );

    const handleSubmitDate = useCallback(
      async (date: ChatDatePayload) => {
        await onSend({ kind: 'date', date }, replyingTo ?? undefined);
      },
      [onSend, replyingTo],
    );

    const handleSubmitEvent = useCallback(
      async (event: ChatEventPayload) => {
        await onSend({ kind: 'event', event }, replyingTo ?? undefined);
      },
      [onSend, replyingTo],
    );

    return (
      <div
        className="relative flex-shrink-0 border-t border-line bg-surface"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {/* Shortcode autocomplete (":fi" → 🔥) */}
        <AnimatePresence>
          {shortcode.results.length > 0 && (
            <motion.ul
              role="listbox"
              aria-label="Emoji suggestions"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.12 }}
              className="absolute bottom-full left-3 z-40 mb-2 w-64 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-xl"
            >
              {shortcode.results.map((e, i) => (
                <li key={e.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === shortcode.active}
                    onMouseDown={(ev) => { ev.preventDefault(); shortcode.choose(e); }}
                    onMouseEnter={() => shortcode.setActive(i)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm ${i === shortcode.active ? 'bg-primary/10 text-ink' : 'text-muted'}`}
                  >
                    <span className="text-xl leading-none">{nativeFor(e, getSkinTone())}</span>
                    <span className="truncate">:{e.id}:</span>
                  </button>
                </li>
              ))}
              <li className="px-2 pb-0.5 pt-1 text-[10px] text-muted">↑↓ to navigate · Tab/Enter to insert · Esc to dismiss</li>
            </motion.ul>
          )}
        </AnimatePresence>
        {replyingTo && (
          <div className="flex items-center gap-2 px-3 sm:px-4 pt-3 pb-1">
            <div className="flex-1 min-w-0">
              <ReplyPreview senderName={replyingTo.senderName} text={replyingTo.text} compact />
            </div>
            <button
              onClick={onClearReply}
              aria-label="Cancel reply"
              className="w-8 h-8 rounded-ui flex items-center justify-center text-muted hover:text-ink hover:bg-surface-2 transition-all flex-shrink-0"
            >
              <X size={12} />
            </button>
          </div>
        )}

        <div className="flex items-end gap-1.5 sm:gap-2 p-2 sm:p-3 md:p-4">
          {/* Emoji picker */}
          <div className="relative flex-shrink-0">
            <button
              onClick={toggleEmoji}
              className={`w-10 h-10 rounded-ui border flex items-center justify-center transition-all flex-shrink-0 ${
                showEmoji
                  ? 'bg-primary/12 border-primary/30 text-primary'
                  : 'bg-surface-2 border-line text-muted hover:text-ink hover:bg-surface'
              }`}
              title="Emoji"
              aria-label="Insert emoji"
              aria-expanded={showEmoji}
            >
              <Smile size={16} />
            </button>
            <AnimatePresence>
              {showEmoji && <EmojiPicker onSelect={handleInsertText} onClose={() => setShowEmoji(false)} {...(currentUserId ? { userId: currentUserId } : {})} />}
            </AnimatePresence>
          </div>

          {/* Quick suggestions */}
          <div className="relative flex-shrink-0">
            <button
              onClick={toggleSuggestions}
              className={`w-10 h-10 rounded-ui border flex items-center justify-center transition-all flex-shrink-0 ${
                showSuggestions
                  ? 'bg-primary/12 border-primary/30 text-primary'
                  : 'bg-surface-2 border-line text-muted hover:text-ink hover:bg-surface'
              }`}
              title="Quick replies"
              aria-label="Quick replies"
              aria-expanded={showSuggestions}
            >
              <Zap size={15} fill={showSuggestions ? 'currentColor' : 'none'} />
            </button>
            <AnimatePresence>
              {showSuggestions && <QuickSuggestions onSelect={handleInsertText} onClose={() => setShowSuggestions(false)} />}
            </AnimatePresence>
          </div>

          {/* Attachments menu */}
          <div className="relative flex-shrink-0" ref={attachMenuRef}>
            <button
              onClick={toggleAttach}
              className={`w-10 h-10 rounded-ui border flex items-center justify-center transition-all ${
                showAttachMenu
                  ? 'bg-primary/12 border-primary/30 text-primary'
                  : 'bg-surface-2 border-line text-muted hover:text-ink hover:bg-surface'
              }`}
              title="Attach"
              aria-label="Attach"
              aria-haspopup="menu"
              aria-expanded={showAttachMenu}
            >
              <Plus size={16} />
            </button>
            <AnimatePresence>
              {showAttachMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.12 }}
                  className="absolute bottom-12 left-0 max-[380px]:left-auto max-[380px]:right-0 bg-surface border border-line rounded-ui shadow-xl p-1 min-w-[180px] max-w-[calc(100vw-1rem)] z-20"
                >
                  <MenuItem
                    icon={<User size={14} />}
                    label="Share contact"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowContactModal(true);
                    }}
                  />
                  <MenuItem
                    icon={<MapPin size={14} />}
                    label="Share location"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowLocationModal(true);
                    }}
                  />
                  <MenuItem
                    icon={<Calendar size={14} />}
                    label="Share date"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowDateModal(true);
                    }}
                  />
                  <MenuItem
                    icon={<CalendarPlus size={14} />}
                    label="Create event"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowEventModal(true);
                    }}
                  />
                  <MenuItem icon={<ImageIcon size={14} />} label="Image (coming soon)" onClick={() => setShowAttachMenu(false)} disabled />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {questionHint?.inputType === 'date' && !disabled && (
            <input
              type="date"
              aria-label="Pick a date"
              onChange={(e) => { if (e.target.value) inputRef.current?.insertText(e.target.value); }}
              className="h-10 w-10 shrink-0 cursor-pointer rounded-ui border border-line bg-surface-2 px-1 text-xs text-ink sm:w-36"
            />
          )}
          <ThreadInput
            ref={inputRef}
            value={text}
            onChange={handleChange}
            onSend={handleSend}
            placeholder={placeholder}
            onShortcodeQuery={shortcode.setQuery}
            onSuggestionKey={shortcode.onKey}
            inputMode={questionHint?.inputMode ?? 'text'}
            disabled={disabled || sending}
          />

          <button
            onClick={handleSend}
            disabled={!text.trim() || sending || disabled}
            aria-label={sending ? 'Sending message' : 'Send message'}
            aria-busy={sending}
            title="Send"
            className="w-10 h-10 rounded-ui bg-button text-button-fg flex items-center justify-center hover:opacity-90 active:scale-95 transition disabled:opacity-40 flex-shrink-0"
          >
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </div>

        <ShareContactModal open={showContactModal} onClose={() => setShowContactModal(false)} onSubmit={handleSubmitContact} />
        <ShareLocationModal open={showLocationModal} onClose={() => setShowLocationModal(false)} onSubmit={handleSubmitLocation} />
        <ShareDateModal open={showDateModal} onClose={() => setShowDateModal(false)} onSubmit={handleSubmitDate} />
        <CreateEventModal open={showEventModal} onClose={() => setShowEventModal(false)} onSubmit={handleSubmitEvent} />
      </div>
    );
  },
);

MessageComposer.displayName = 'MessageComposer';

interface MenuItemProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

const MenuItem: React.FC<MenuItemProps> = ({ icon, label, onClick, disabled }) => (
  <button
    type="button"
    role="menuitem"
    onClick={onClick}
    disabled={disabled}
    className={`w-full text-left px-3 py-2 rounded-ui text-sm flex items-center gap-2 transition-colors ${
      disabled ? 'text-muted cursor-not-allowed' : 'text-ink hover:bg-surface-2'
    }`}
  >
    {icon}
    {label}
  </button>
);
