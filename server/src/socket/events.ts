/**
 * Realtime contract: namespaces, room names and the typed event maps.
 *
 * The client mirrors this file in client/src/services/socket/events.ts —
 * keep names and payload shapes in sync when changing either side.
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
 * Who may connect to a namespace:
 *  - `user`     — a signed-in user (JWT + live session) is required.
 *  - `guestable`— signed-in user, or a guest holding a scoped signed token
 *                 (chat link signature / support guest ticket token).
 *  - `public`   — anyone; a valid token still attaches the user.
 */
export type NamespaceAccess = 'user' | 'guestable' | 'public';
export const NS_ACCESS: Record<NamespaceName, NamespaceAccess> = {
  [NS.booking]:         'public',     // public seat map is read-only
  [NS.supportMessages]: 'guestable',  // guest tickets via x-guest-token equivalent
  [NS.supportList]:     'user',
  [NS.hashtag]:         'public',
  [NS.chatMessages]:    'guestable',  // signed chat links
  [NS.chatList]:        'user',
  [NS.notifications]:   'user',
  [NS.presence]:        'user',
};

// ── Room names (single source; never build these strings inline) ──────────
export const rooms = {
  user:         (userId: string) => `user:${userId}`,
  session:      (sessionId: string) => `session:${sessionId}`,
  showtime:     (showtimeId: string) => `showtime:${showtimeId}`,
  conversation: (conversationId: string) => `conv:${conversationId}`,
  chatList:     (conversationId: string) => `clist:${conversationId}`,
  issue:        (issueId: string) => `issue:${issueId}`,
  hashtag:      (slug: string) => `hashtag:${slug}`,
  /** Every connected support agent (support.manage) on the support-list namespace. */
  supportStaff: 'support:staff',
  // Notification broadcast groups
  all: 'all', guests: 'guests', authenticated: 'authenticated', admins: 'admins', resellers: 'resellers',
} as const;

/** Error codes carried on `connect_error.data.code` and on ack `{ ok:false, code }`. */
export type SocketErrorCode = 'TOKEN_EXPIRED' | 'UNAUTHORIZED' | 'WRONG_PORTAL' | 'FORBIDDEN' | 'INVALID' | 'RATE_LIMITED' | 'NOT_FOUND';

export type Ack = (res: { ok: true } | { ok: false; code: SocketErrorCode }) => void;

// ── Client → server ─────────────────────────────────────────────────────────
export interface ClientToServerEvents {
  // booking (read-only: seat state changes come from REST)
  join_showtime:      (showtimeId: string, ack?: Ack) => void;
  leave_showtime:     (showtimeId: string) => void;
  // chat messages
  join_conversation:  (conversationId: string, ack?: Ack) => void;
  leave_conversation: (conversationId: string) => void;
  /** chat: `{ conversationId }`; hashtag: `{ slug }` (each namespace validates its own shape). */
  typing:             (payload: { conversationId: string } | { slug: string }) => void;
  stop_typing:        (payload: { conversationId: string }) => void;
  // support
  join_issue:         (issueId: string, ack?: Ack) => void;
  leave_issue:        (issueId: string) => void;
  // hashtag
  join:               (payload: { slug: string }) => void;
  leave:              (payload: { slug: string }) => void;
}

// ── Server → client ─────────────────────────────────────────────────────────
export interface SeatEvent { seatId: string; status?: string }
/** Chatbot bot ↔ live-agent control (modules/chatbot/bot.handoff.ts). */
export interface ConversationControlPayload {
  conversationId: string; botId: string; mode: 'bot' | 'waiting' | 'live';
  assignedTo: { userId: string; name: string; avatarUrl: string } | null; requestedAt: string | null; since: string;
}
export interface ServerToClientEvents {
  seat_locked:          (p: SeatEvent) => void;
  seat_released:        (p: SeatEvent) => void;
  seat_booked:          (p: SeatEvent) => void;
  new_message:          (m: Record<string, unknown>) => void;
  receipts_update:      (p: Record<string, unknown>) => void;
  user_typing:          (p: { conversationId: string; userId: string | null; name: string }) => void;
  user_stop_typing:     (p: { conversationId: string; userId: string | null }) => void;
  message_deleted:      (p: { conversationId: string; messageId: string }) => void;
  /** Chatbot: an interactive bot message was answered / expired (modules/chatbot/bot.contract.ts). */
  bot_message_updated:  (p: { conversationId: string; messageId: string; interactive: { nodeId: string; state: 'open' | 'answered' | 'expired'; answer?: string } }) => void;
  /** Chatbot: bot ↔ live agent control changed (conversation room). */
  conversation_control_changed: (p: ConversationControlPayload) => void;
  /** Chatbot: staff handoff queue changed (owner user room + support:staff). */
  handoff_queue_changed: (p: ConversationControlPayload & { ownerId: string }) => void;
  unread_changed:       (p: Record<string, unknown>) => void;
  conversation_updated: (p: Record<string, unknown>) => void;
  new_conversation:     (p: Record<string, unknown>) => void;
  new_reply:            (p: Record<string, unknown>) => void;
  status_changed:       (p: { issueId: string; status: string }) => void;
  issue_updated:        (p: Record<string, unknown>) => void;
  notification_received:(p: Record<string, unknown>) => void;
  status_change:        (p: { userId: string; isOnline: boolean; lastSeen?: Date | undefined }) => void;
  'hashtag:viewers':    (p: { slug: string; viewers: number }) => void;
  'hashtag:stats':      (p: { slug: string; hashtag: unknown }) => void;
  'hashtag:typing':     (p: { slug: string; userName?: string | undefined }) => void;
  'post:new':           (p: Record<string, unknown>) => void;
  'post:liked':         (p: Record<string, unknown>) => void;
  [event: string]:      (...args: any[]) => void;
}

/** Identity the handshake attaches. Handlers trust only this, never payloads. */
export interface SocketData {
  userId:    string | null;
  userName:  string;
  role:      string | null;
  sessionId: string | null;
  isGuest:   boolean;
  /** Full user doc for permission checks (registered users only). */
  user?:     import('../interfaces/auth.interface.js').AuthUser;
  /** Chat conversation a guest signed link covers. */
  allowedConversationId?: string;
  /** Guest support tickets proven by their per-ticket token. */
  guestIssueIds?: string[];
}
