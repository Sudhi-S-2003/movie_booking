import { EmitterSocket } from '../emitter-socket.js';
import { NS, type SocketErrorCode } from '../events.js';

/** Emit `typing` at most this often while the user keeps typing. */
const TYPING_THROTTLE_MS = 2_000;
/** Send `stop_typing` automatically after this much idle time. */
const TYPING_IDLE_MS = 3_000;

/**
 * Chat messages — per-conversation room events.
 * Signed-in users or guests with a signed link (the server derives identity).
 * Events: new_message, receipts_update, user_typing, user_stop_typing, message_deleted
 */
class ChatMessagesSocketService extends EmitterSocket {
  private typing = new Map<string, { lastSent: number; idle: ReturnType<typeof setTimeout> }>();

  constructor() {
    super(NS.chatMessages, 'guestable');
  }

  /**
   * Hold the conversation room (ref-counted, re-joined on reconnect). Returns release.
   *
   * The server acks every join. A FORBIDDEN ack (removed from the group,
   * revoked guest link, …) — on the first join or any re-join after a
   * reconnect — is surfaced through `onForbidden` so the caller can leave
   * the conversation instead of silently receiving nothing.
   */
  joinConversation(conversationId: string, onForbidden?: (code: SocketErrorCode) => void): () => void {
    return this.acquireRoom(
      `conv:${conversationId}`,
      () => {
        void this.emitWithAck('join_conversation', conversationId).then((res) => {
          if (!res.ok && (res.code === 'FORBIDDEN' || res.code === 'NOT_FOUND' || res.code === 'UNAUTHORIZED')) onForbidden?.(res.code);
        });
      },
      () => { this.socket.emit('leave_conversation', conversationId); },
    );
  }

  /** Throttled typing signal with automatic stop after idle. */
  sendTyping(conversationId: string) {
    const now = Date.now();
    const t = this.typing.get(conversationId);
    if (t) clearTimeout(t.idle);
    const idle = setTimeout(() => this.sendStopTyping(conversationId), TYPING_IDLE_MS);
    const due = !t || now - t.lastSent >= TYPING_THROTTLE_MS;
    if (due) this.socket.emit('typing', { conversationId });
    this.typing.set(conversationId, { lastSent: due ? now : t!.lastSent, idle });
  }

  sendStopTyping(conversationId: string) {
    const t = this.typing.get(conversationId);
    if (!t) return;
    clearTimeout(t.idle);
    this.typing.delete(conversationId);
    this.socket.emit('stop_typing', { conversationId });
  }
}

export const chatMessagesSocket = new ChatMessagesSocketService();
