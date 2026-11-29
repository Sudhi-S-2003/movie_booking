import { memo, useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Button, Modal, SearchInput } from '../../../../components/ui/index.js';
import { chatbotControlApi, type AvailableBot, type BotAgent } from '../../../../services/api/chatbotControl.api.js';
import { toast } from '../../../../utils/toast.js';
import { useAuthStore } from '../../../../store/authStore.js';
import { dashboardPrefix } from '../../../platform/useAccount.js';
import { GroupBotPanel } from '../../members/GroupBotPanel.js';

/** Whether any bot is available to chat with (hides the menu item on 0 items / 404). */
export const useAvailableBots = (enabled: boolean) => {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    chatbotControlApi.available().then((b) => alive && setCount(b.length)).catch(() => alive && setCount(0));
    return () => { alive = false; };
  }, [enabled]);
  return count;
};

/** "Chat with a bot…": searchable list → start/reuse a dedicated conversation and open it. */
export const ChatWithBotModal = memo(({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [q, setQ] = useState('');
  const [bots, setBots] = useState<AvailableBot[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = window.setTimeout(() => {
      chatbotControlApi.available(q).then((b) => alive && setBots(b)).catch(() => alive && setBots([]));
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [open, q]);

  const start = async (botId: string) => {
    if (busy) return;
    setBusy(botId);
    try {
      const { conversationId } = await chatbotControlApi.startConversation(botId);
      onClose();
      navigate(`${dashboardPrefix(user?.role)}/chat/${conversationId}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not start the conversation');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Chat with a bot" size="sm">
      <div className="space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search bots…" />
        {bots === null ? (
          <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-ui bg-surface-2" />)}</div>
        ) : bots.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">No bots found.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-ui border border-line">
            {bots.map((b) => (
              <li key={b.botId} className="flex items-center gap-3 px-3 py-2.5">
                {b.avatarUrl ? (
                  <img src={b.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Bot size={17} /></span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{b.name}</p>
                  {b.description && <p className="line-clamp-2 text-xs text-muted">{b.description}</p>}
                  {b.ownerName && <p className="truncate text-[11px] text-muted">by {b.ownerName}</p>}
                </div>
                <Button size="sm" loading={busy === b.botId} disabled={!!busy} onClick={() => void start(b.botId)}>Chat</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
});
ChatWithBotModal.displayName = 'ChatWithBotModal';

/** "Assign…": pick a staff member eligible for this bot. */
export const AssignModal = memo(({ open, onClose, botId, onAssign }: {
  open: boolean;
  onClose: () => void;
  botId: string;
  onAssign: (userId: string) => Promise<void>;
}) => {
  const [q, setQ] = useState('');
  const [agents, setAgents] = useState<BotAgent[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = window.setTimeout(() => {
      chatbotControlApi.agents(botId, q).then((a) => alive && setAgents(a)).catch(() => alive && setAgents([]));
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [open, botId, q]);

  const pick = async (userId: string) => {
    if (busy) return;
    setBusy(userId);
    try { await onAssign(userId); onClose(); } catch { /* toast already shown */ } finally { setBusy(null); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Assign conversation" size="sm">
      <div className="space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search team members…" />
        {agents === null ? (
          <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-11 animate-pulse rounded-ui bg-surface-2" />)}</div>
        ) : agents.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">No team members found.</p>
        ) : (
          <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-ui border border-line">
            {agents.map((a) => (
              <li key={a.userId} className="flex items-center gap-3 px-3 py-2">
                <Avatar name={a.name} src={a.avatarUrl || null} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{a.name}</p>
                  <p className="truncate text-xs text-muted">@{a.username}</p>
                </div>
                <Button size="sm" variant="secondary" loading={busy === a.userId} disabled={!!busy} onClick={() => void pick(a.userId)}>Assign</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
});
AssignModal.displayName = 'AssignModal';

/** "Add a bot…" for groups: the group settings picker in a modal. */
export const AddBotModal = memo(({ open, onClose, conversationId }: { open: boolean; onClose: () => void; conversationId: string }) => (
  <Modal open={open} onClose={onClose} title="Add a bot" description="In groups the bot answers when @mentioned, to its own prompts and triggers." size="sm">
    <GroupBotPanel conversationId={conversationId} />
  </Modal>
));
AddBotModal.displayName = 'AddBotModal';
