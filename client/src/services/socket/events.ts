/**
 * Realtime contract — mirror of server/src/socket/events.ts.
 * Keep namespace names, event names and payload shapes in sync.
 */

export const NS = {
  booking:         '/booking',
  supportMessages: '/support-messages',
  supportList:     '/support-list',
  hashtag:         '/hashtag',
  chatMessages:    '/chat-messages',
  chatList:        '/chat-list',
  notifications:   '/notification-push',
  presence:        '/presence',
} as const;
export type NamespaceName = (typeof NS)[keyof typeof NS];

/**
 * `user` namespaces need a signed-in session; `guestable` accept a signed
 * chat link instead; `public` connect for anyone (a token attaches the user).
 */
export type NamespaceAccess = 'user' | 'guestable' | 'public';

export type SocketErrorCode = 'TOKEN_EXPIRED' | 'UNAUTHORIZED' | 'WRONG_PORTAL' | 'FORBIDDEN' | 'INVALID' | 'RATE_LIMITED' | 'NOT_FOUND';
export type AckResult = { ok: true } | { ok: false; code: SocketErrorCode };

export interface SeatEvent { seatId: string; status?: string }
/** Chatbot bot ↔ live-agent control (modules/chatbot/bot.handoff.ts). */
export interface ConversationControlPayload {
  conversationId: string; botId: string; mode: 'bot' | 'waiting' | 'live';
  assignedTo: { userId: string; name: string; avatarUrl: string } | null; requestedAt: string | null; since: string;
}

/** Client → server events (the server validates every payload). */
export interface ClientToServerEvents {
  join_showtime:      (showtimeId: string, ack?: (r: AckResult) => void) => void;
  leave_showtime:     (showtimeId: string) => void;
  join_conversation:  (conversationId: string, ack?: (r: AckResult) => void) => void;
  leave_conversation: (conversationId: string) => void;
  typing:             (payload: { conversationId: string } | { slug: string }) => void;
  stop_typing:        (payload: { conversationId: string }) => void;
  join_issue:         (issueId: string, ack?: (r: AckResult) => void) => void;
  leave_issue:        (issueId: string) => void;
  join:               (payload: { slug: string }) => void;
  leave:              (payload: { slug: string }) => void;
}

/** Server → client events (payloads typed loosely here; features own the shapes). */
export interface ServerToClientEvents {
  seat_locked:           SeatEvent;
  seat_released:         SeatEvent;
  seat_booked:           SeatEvent;
  new_message:           unknown;
  receipts_update:       unknown;
  user_typing:           { conversationId: string; userId: string | null; name: string };
  user_stop_typing:      { conversationId: string; userId: string | null };
  message_deleted:       { conversationId: string; messageId: string };
  /** Chatbot: bot ↔ live agent control changed (conversation room). */
  conversation_control_changed: ConversationControlPayload;
  /** Chatbot: staff handoff queue changed (owner's user room + support:staff). */
  handoff_queue_changed: ConversationControlPayload & { ownerId: string };
  unread_changed:        unknown;
  conversation_updated:  unknown;
  new_conversation:      unknown;
  new_reply:             unknown;
  status_changed:        { issueId: string; status: string };
  issue_updated:         unknown;
  notification_received: unknown;
  status_change:         { userId: string; isOnline: boolean; lastSeen?: string };
  'hashtag:viewers':     { slug: string; viewers: number };
  'hashtag:stats':       { slug: string; hashtag: unknown };
  'hashtag:typing':      { slug: string; userName?: string };
  'post:new':            { slug: string; post: unknown };
  'post:liked':          { slug: string; postId: string; likeCount: number; liked: boolean };
}
export type ServerEvent = keyof ServerToClientEvents;
