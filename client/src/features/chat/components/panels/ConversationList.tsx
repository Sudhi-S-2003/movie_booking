import React, { memo, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { useChat } from '../context/ChatContext.js';
import { ConversationRow } from './ConversationRow.js';
import { ConversationFilters } from './ConversationFilters.js';
import { HandoffQueue } from './HandoffQueue.js';
import { useHandoffQueue } from '../hooks/useHandoffQueue.js';
import { useAuthStore } from '../../../../store/authStore.js';

/**
 * Left-panel conversation list with the filter bar (search / type / sort /
 * unread-only) and a "new chat" button.
 *
 * Server-side filters (`q`, `type`, `sortBy`, `sortOrder`) come back pre-paged.
 * The `unreadOnly` switch is applied client-side against `unreadCounts`.
 */
export const ConversationList: React.FC = memo(() => {
  const {
    conversations,
    selectedConversation,
    selectConversation,
    conversationsLoading,
    hasMoreConversations,
    loadMoreConversations,
    unreadCounts,
    setShowNewChat,
    conversationFilters,
    conversationFiltersDirty,
    setConversationFilterQ,
    setConversationFilterType,
    setConversationFilterUnreadOnly,
    setConversationFilterSortBy,
    setConversationFilterSortOrder,
    resetConversationFilters,
  } = useChat();

  // Client-side "unread only" slice — keeps pagination untouched.
  const visibleConversations = useMemo(() => {
    if (!conversationFilters.unreadOnly) return conversations;
    return conversations.filter((c) => (unreadCounts[c._id] ?? 0) > 0);
  }, [conversations, conversationFilters.unreadOnly, unreadCounts]);

  // Staff hand-off queue tab (hidden when the API refuses or the user has nothing to manage).
  const { user } = useAuthStore();
  const queue = useHandoffQueue(!!user);
  const [tab, setTab] = useState<'all' | 'handoffs'>('all');
  const showQueueTab = queue.available && (user?.role !== 'user' || queue.waiting.length + queue.live.length > 0);

  const showEmptyState =
    visibleConversations.length === 0 && !conversationsLoading;

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0">
      {/* Header */}
      <div
        className="flex-shrink-0 border-b border-line px-3 pb-3 space-y-2.5 sm:px-4"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">
            Messages
          </h2>
          <button
            onClick={() => setShowNewChat(true)}
            className="w-9 h-9 rounded-ui bg-button text-button-fg flex items-center justify-center hover:opacity-90 transition"
            title="New chat"
            aria-label="Start a new chat"
          >
            <Plus size={15} />
          </button>
        </div>

        {showQueueTab && (
          <div className="flex gap-1 rounded-ui bg-surface p-0.5" role="tablist" aria-label="Conversation views">
            {(['all', 'handoffs'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-[calc(var(--radius-ui,8px)-2px)] px-2 py-1.5 text-xs font-medium transition-colors ${
                  tab === t ? 'bg-surface-2 text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {t === 'all' ? 'All chats' : 'Waiting for you'}
                {t === 'handoffs' && queue.waiting.length > 0 && (
                  <motion.span
                    key={queue.waiting.length}
                    initial={{ scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white"
                  >
                    {queue.waiting.length}
                  </motion.span>
                )}
              </button>
            ))}
          </div>
        )}

        <ConversationFilters
          value={conversationFilters}
          onChangeQ={setConversationFilterQ}
          onChangeType={setConversationFilterType}
          onToggleUnread={setConversationFilterUnreadOnly}
          onChangeSortBy={setConversationFilterSortBy}
          onChangeSortOrder={setConversationFilterSortOrder}
          onReset={resetConversationFilters}
          isDirty={conversationFiltersDirty}
        />
      </div>

      {/* List */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        {tab === 'handoffs' && showQueueTab ? (
          <HandoffQueue waiting={queue.waiting} live={queue.live} loading={queue.loading} onChanged={() => void queue.refresh()} />
        ) : (<>
        {showEmptyState && !(conversationsLoading) && (
          <EmptyState dirty={conversationFiltersDirty} onReset={resetConversationFilters} />
        )}

        {visibleConversations.map((conv) => (
          <motion.div key={conv._id} layout="position" transition={{ duration: 0.18, ease: "easeOut" }}>
          <ConversationRow

            conversation={conv}
            isSelected={selectedConversation?._id === conv._id}
            unreadCount={unreadCounts[conv._id] ?? 0}
            onSelect={() => selectConversation(conv)}
          />
          </motion.div>
        ))}

        {/* Server-side pagination — unaffected by client-side unreadOnly slice. */}
        {hasMoreConversations && (
          <button
            onClick={loadMoreConversations}
            disabled={conversationsLoading}
            className="w-full py-3 text-xs text-muted hover:text-ink transition-colors font-medium"
          >
            {conversationsLoading ? 'Loading...' : 'Load more'}
          </button>
        )}

        {conversationsLoading && visibleConversations.length === 0 && (
          <div className="space-y-1 p-2" aria-busy="true" aria-label="Loading conversations">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-ui px-2 py-2.5">
                <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-surface" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-surface" />
                  <div className="h-2.5 w-3/4 animate-pulse rounded bg-surface" />
                </div>
              </div>
            ))}
          </div>
        )}
        </>)}
      </div>
    </div>
  );
});

ConversationList.displayName = 'ConversationList';

// ── Subcomponents ────────────────────────────────────────────────────────────

const EmptyState: React.FC<{ dirty: boolean; onReset: () => void }> = ({ dirty, onReset }) => (
  <div className="flex flex-col items-center justify-center py-16 text-center px-4">
    {dirty ? (
      <>
        <p className="text-xs text-muted font-medium">No matches</p>
        <p className="text-xs text-muted mt-1">Try a different search or clear the filters</p>
        <button
          onClick={onReset}
          className="mt-3 text-xs font-semibold text-accent-blue hover:text-accent-blue/80 transition-colors"
        >
          Clear filters
        </button>
      </>
    ) : (
      <>
        <p className="text-xs text-muted font-medium">No conversations yet — start one with the new chat button.</p>
        <p className="text-xs text-muted mt-1">Start a new chat to begin messaging</p>
      </>
    )}
  </div>
);
