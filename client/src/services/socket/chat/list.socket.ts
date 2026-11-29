import { EmitterSocket } from '../emitter-socket.js';
import { NS } from '../events.js';

/**
 * Chat list — user-scoped conversation list events (signed-in only; rooms are
 * derived server-side from membership).
 * Events: unread_changed, conversation_updated, new_conversation
 */
class ChatListSocketService extends EmitterSocket {
  constructor() {
    super(NS.chatList, 'user');
  }
}

export const chatListSocket = new ChatListSocketService();
