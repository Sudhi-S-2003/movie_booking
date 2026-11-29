// Outgoing webhook event catalogue. Adding an event = add it here + publish it.

export const WEBHOOK_EVENTS = [
  'message.created',
  'conversation.created',
  'member.added',
  'member.removed',
  'ticket.created',
  'ticket.replied',
  'ticket.status_changed',
] as const;

export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

/** Synthetic event sent by "send test event"; not subscribable. */
export const TEST_EVENT = 'webhook.test' as const;

/**
 * What an event is about — decides which endpoint owners may receive it.
 *   conversation: owner is a member, or a reseller whose subtree holds the creator
 *   ticket:       owner opened it, is support staff, or a reseller whose subtree holds the opener
 */
export type WebhookScope =
  | { kind: 'conversation'; conversationId: string }
  | { kind: 'ticket'; ticketId: string };
