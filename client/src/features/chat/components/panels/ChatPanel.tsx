import { memo, useCallback, useMemo, useRef } from 'react';
import { confirmDialog } from '../../../../utils/confirm.js';
import { toast } from '../../../../utils/toast.js';
import { useChat } from '../context/ChatContext.js';
import { ChatHeader } from './ChatHeader.js';
import { MessageThread } from './MessageThread.js';
import { MessageComposer } from './MessageComposer.js';
import { EmptyState } from '../ui/EmptyState.js';
import { questionHintFor } from '../ui/bubbles/bot/questionHint.js';
import { BotControlBar } from './BotControlBar.js';
import { useConversationControl } from '../hooks/useConversationControl.js';

/**
 * Right-panel chat view: header + message thread + composer.
 * Shows an empty state when no conversation is selected.
 */
export const ChatPanel = memo(() => {
  const {
    selectedConversation,
    selectConversation,
    messages,
    initialLoading,
    hasBefore,
    hasAfter,
    beforeCursor,
    afterCursor,
    loadBeforeMessages,
    loadAfterMessages,
    sendMessage,
    retryMessage,
    deleteMessage,
    scroll,
    scrollToMessage,
    lastReadMessageId,
    typingUsers,
    sendTyping,
    sendStopTyping,
    replyingTo,
    setReplyingTo,
    currentUserId,
    guestSession,
  } = useChat();
  const botControl = useConversationControl(selectedConversation?._id);
  const isStaff = !!botControl.control?.canManage;

  // Confirm, guard against double clicks, and report the real outcome
  // (deleteMessage updates the thread locally on success and rejects on failure).
  const questionHint = useMemo(() => questionHintFor(messages), [messages]);
  const pendingDeletes = useRef(new Set<string>());
  const handleDelete = useCallback(async (messageId: string) => {
    if (pendingDeletes.current.has(messageId)) return;
    const ok = await confirmDialog({
      title: "Delete message?",
      message: "This message will be removed for everyone in the chat.",
      confirmText: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    pendingDeletes.current.add(messageId);
    const toastId = toast.loading("Deleting message…");
    try {
      // deleteMessage rejects when the server refuses, so success here is real.
      await deleteMessage(messageId);
      toast.success("Message deleted", toastId);
    } catch {
      toast.error("Could not delete the message", toastId);
    } finally {
      pendingDeletes.current.delete(messageId);
    }
  }, [deleteMessage]);

  if (!selectedConversation) {
    return (
      <EmptyState
        title="No chat selected"
        subtitle="Select a conversation from the list or start a new one"
      />
    );
  }

  const isSystem = selectedConversation.type === 'system';

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0">
      <ChatHeader
        conversation={selectedConversation}
        currentUserId={currentUserId}
        control={botControl.control}
        controlPending={botControl.pending}
        onControl={botControl.run}
        isStaff={isStaff}
        guest={!!guestSession}
        typingUsers={typingUsers}
        onBack={() => selectConversation(null)}
      />
      <BotControlBar
        control={botControl.control}
        pending={botControl.pending}
        run={botControl.run}
        isStaff={isStaff}
        currentUserId={currentUserId}
      />

      <MessageThread
        messages={messages}
        initialLoading={initialLoading}
        hasBefore={hasBefore}
        hasAfter={hasAfter}
        beforeCursor={beforeCursor}
        afterCursor={afterCursor}
        conversationId={selectedConversation._id}
        currentUserId={currentUserId}
        guestSession={guestSession}
        lastReadMessageId={lastReadMessageId}
        typingUsers={typingUsers}
        scroll={scroll}
        onLoadBefore={loadBeforeMessages}
        onLoadAfter={loadAfterMessages}
        onReply={setReplyingTo}
        onDelete={handleDelete}
        onRetry={retryMessage}
        onJumpToMessage={scrollToMessage}
      />

      {!isSystem && (
        <MessageComposer
          replyingTo={replyingTo}
          onClearReply={() => setReplyingTo(null)}
          onSend={sendMessage}
          onTyping={sendTyping}
          onStopTyping={sendStopTyping}
          questionHint={questionHint}
          {...(selectedConversation.settings?.onlyAdminsCanPost && selectedConversation.myRole === 'member'
            ? { disabled: true, placeholder: 'Only admins can send messages' }
            : {})}
        />
      )}

      {isSystem && (
        <div className="flex-shrink-0 border-t border-line py-3 text-center">
          <p className="text-xs text-muted font-medium">
            System notifications — replies are not available
          </p>
        </div>
      )}
    </div>
  );
});

ChatPanel.displayName = 'ChatPanel';
