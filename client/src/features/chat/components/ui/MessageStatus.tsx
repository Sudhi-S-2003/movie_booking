import { memo } from 'react';
import { AlertCircle, Check, CheckCheck, Clock3 } from 'lucide-react';
import type { DeliveryStatus } from '../types.js';

interface MessageStatusProps {
  status?:    DeliveryStatus;
  isSending?: boolean;
  isFailed?:  boolean;
  /** Rendered on a primary-coloured bubble (own text) — use light ticks. */
  onPrimary?: boolean;
  /** Own messages: recipients who read it / whether everyone has. */
  readCount?: number;
  readByAll?: boolean;
  /** Group chat: tooltip shows "Read by N". */
  isGroup?:   boolean;
}

/**
 * Delivery ticks: clock (sending) → ✓ (sent) → grey ✓✓ (read by some) →
 * coloured ✓✓ (read by all). Falls back to `status === 'read'` when the
 * server doesn't send counts.
 */
export const MessageStatus = memo(({ status, isSending, isFailed, onPrimary, readCount, readByAll, isGroup }: MessageStatusProps) => {
  const base = onPrimary ? 'text-white/75' : 'text-muted';
  if (isFailed) return <AlertCircle size={13} className="text-red-400" aria-label="Failed to send" />;
  if (isSending) return <Clock3 size={12} className={base} aria-label="Sending" />;

  const all = readByAll ?? (readCount === undefined && status === 'read');
  const some = !all && (readCount ?? 0) > 0;
  const label = all ? 'Read' : some ? (isGroup ? `Read by ${readCount}` : 'Read') : 'Sent';

  if (all) {
    return (
      <span title={isGroup && readCount ? `Read by ${readCount}` : 'Read'} className="inline-flex">
        <CheckCheck size={14} className={onPrimary ? 'text-sky-200' : 'text-sky-500'} aria-label={label} />
      </span>
    );
  }
  if (some) {
    return (
      <span title={label} className="inline-flex">
        <CheckCheck size={14} className={base} aria-label={label} />
      </span>
    );
  }
  return (
    <span title="Sent" className="inline-flex">
      <Check size={13} className={base} aria-label="Sent" />
    </span>
  );
});

MessageStatus.displayName = 'MessageStatus';
