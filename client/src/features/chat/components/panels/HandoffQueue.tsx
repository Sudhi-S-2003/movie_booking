import { memo, useState } from 'react';
import { motion } from 'framer-motion';
import { Bot, Headset, Ticket } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../../components/ui/index.js';
import { chatbotControlApi, type HandoffItem } from '../../../../services/api/chatbotControl.api.js';
import { toast } from '../../../../utils/toast.js';
import { useAuthStore } from '../../../../store/authStore.js';
import { dashboardPrefix } from '../../../platform/useAccount.js';

const waitedFor = (iso: string | null): string => {
  if (!iso) return '';
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
};

/**
 * Staff hand-off queue: conversations waiting for a person (oldest first)
 * and ones already live. "Take over" assigns to the caller and opens the chat.
 */
export const HandoffQueue = memo(({ waiting, live, loading, onChanged }: {
  waiting: HandoffItem[];
  live: HandoffItem[];
  loading: boolean;
  onChanged: () => void;
}) => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [busy, setBusy] = useState<string | null>(null);
  const open = (id: string) => navigate(`${dashboardPrefix(user?.role)}/chat/${id}`);

  const takeOver = async (id: string) => {
    if (busy) return;
    setBusy(id);
    try {
      await chatbotControlApi.takeOver(id);
      toast.success('You are now chatting live');
      onChanged();
      open(id);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not take over');
    } finally {
      setBusy(null);
    }
  };

  if (loading && waiting.length === 0 && live.length === 0) {
    return (
      <div className="space-y-2 p-3" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-ui bg-surface" />)}
      </div>
    );
  }

  const Row = ({ item, isLive }: { item: HandoffItem; isLive: boolean }) => (
    <motion.li layout="position" transition={{ duration: 0.18 }} className="border-b border-line px-3 py-2.5 last:border-b-0 sm:px-4">
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => open(item.conversationId)} className="min-w-0 flex-1 text-left">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
            {item.title || 'Conversation'}
          </p>
          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
            <Bot size={11} className="shrink-0" /> {item.botName || 'Bot'}
            {isLive && item.assignedTo && <> · with {item.assignedTo.name}</>}
          </p>
          {item.lastMessageText && <p className="mt-0.5 truncate text-xs text-muted">{item.lastMessageText}</p>}
        </button>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className={`text-[11px] font-medium tabular-nums ${isLive ? 'text-emerald-500' : 'text-amber-500'}`}>
            {isLive ? 'Live' : waitedFor(item.requestedAt ?? item.since)}
          </span>
          {!isLive && (
            <Button size="sm" loading={busy === item.conversationId} disabled={!!busy} onClick={() => void takeOver(item.conversationId)}>
              <Headset size={13} /> Take over
            </Button>
          )}
          {item.ticketId && (
            <button
              type="button"
              onClick={() => navigate(`${dashboardPrefix(user?.role)}/support/${item.ticketId}`)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
            >
              <Ticket size={11} /> Ticket
            </button>
          )}
        </div>
      </div>
    </motion.li>
  );

  return (
    <div className="pb-4">
      <h3 className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted sm:px-4">Waiting · {waiting.length}</h3>
      {waiting.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted">Nobody is waiting. 🎉</p>
      ) : (
        <ul>{waiting.map((i) => <Row key={i.conversationId} item={i} isLive={false} />)}</ul>
      )}
      <h3 className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-muted sm:px-4">Live · {live.length}</h3>
      {live.length === 0 ? (
        <p className="px-4 py-4 text-center text-xs text-muted">No live chats.</p>
      ) : (
        <ul>{live.map((i) => <Row key={i.conversationId} item={i} isLive />)}</ul>
      )}
    </div>
  );
});

HandoffQueue.displayName = 'HandoffQueue';
