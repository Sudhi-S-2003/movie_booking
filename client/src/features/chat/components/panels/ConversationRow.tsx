import { memo } from 'react';
import { ChatAvatar } from '../ui/ChatAvatar.js';
import { useChat } from '../context/ChatContext.js';
import { PREVIEW_MAX_LENGTH } from '../constants.js';
import type { Conversation } from '../types.js';

interface ConversationRowProps {
  conversation: Conversation;
  isSelected: boolean;
  unreadCount: number;
  onSelect: () => void;
}

export const ConversationRow = memo(({ conversation, isSelected, unreadCount, onSelect }: ConversationRowProps) => {
  const { currentUserId } = useChat();

  // Server already resolves the display name for every row type:
  //   • direct → opposite participant's name (computed in `attachDirectPeer`)
  //   • group  → saved group title
  //   • system → saved notification title
  const displayName = conversation.type === 'bot'
    ? conversation.peer?.name ?? conversation.title ?? 'Bot'
    : conversation.title ?? (conversation.type === 'system' ? 'Notification' : 'Chat');

  const preview = conversation.lastMessageText ? conversation.lastMessageText.slice(0, PREVIEW_MAX_LENGTH) : 'No messages yet';

  const timeLabel = conversation.lastMessageAt ? formatRelativeTime(conversation.lastMessageAt) : '';

  return (
    <button
      onClick={onSelect}
      className={`w-full flex items-center gap-2.5 sm:gap-3 px-3 sm:px-4 py-3 sm:py-3.5 text-left transition-all hover:bg-surface ${
        isSelected ? 'bg-primary/10 border-l-2 border-primary' : 'border-l-2 border-transparent'
      }`}
    >
      <ChatAvatar conversation={conversation} currentUserId={currentUserId} size="md" />

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className={`text-sm truncate text-ink ${unreadCount > 0 ? 'font-semibold' : 'font-medium'}`}>{displayName}</span>
          {conversation.type === 'bot' && <span className="shrink-0 rounded bg-primary/10 px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-primary">Bot</span>}
          <span className={`text-xs flex-shrink-0 tabular-nums ${unreadCount > 0 ? 'text-primary font-semibold' : 'text-muted'}`}>
            {timeLabel}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p className={`text-xs truncate line-clamp-1 ${unreadCount > 0 ? 'text-ink' : 'text-muted'}`}>
            {conversation.lastMessageSender && conversation.type !== 'direct' && (
              <span className="text-muted">{conversation.lastMessageSender}: </span>
            )}
            {preview}
          </p>

          {unreadCount > 0 && (
            <span className="flex-shrink-0 min-w-5 h-5 px-1.5 bg-primary rounded-full flex items-center justify-center text-xs font-semibold text-button-fg">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
});

ConversationRow.displayName = 'ConversationRow';

// ── Helper ───────────────────────────────────────────────────────────────────

function formatRelativeTime(dateStr: string): string {
  const now = Date.now();
  const d = new Date(dateStr).getTime();
  const diff = now - d;

  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);

  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 7) return `${days}d`;
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
