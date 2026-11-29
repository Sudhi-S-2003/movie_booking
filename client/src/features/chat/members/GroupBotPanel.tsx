import { memo, useEffect, useState } from 'react';
import { Bot, Plus, Trash2 } from 'lucide-react';
import { Button, Dropdown } from '../../../components/ui/index.js';
import { chatbotControlApi, type BotSummary, type ConversationControl } from '../../../services/api/chatbotControl.api.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { toast } from '../../../utils/toast.js';

/**
 * Group settings → "Bot": bind one of the account's live bots to this group
 * (in groups it answers on @mention, its own prompts and triggers) or remove it.
 */
export const GroupBotPanel = memo(({ conversationId }: { conversationId: string }) => {
  const [control, setControl] = useState<ConversationControl | null>(null);
  const [bots, setBots] = useState<BotSummary[]>([]);
  const [choice, setChoice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    const [c, list] = await Promise.all([
      chatbotControlApi.getControl(conversationId).catch(() => null),
      chatbotControlApi.listBots({ status: 'live' }).catch(() => [] as BotSummary[]),
    ]);
    setControl(c);
    setBots(list);
    setLoading(false);
  };
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [conversationId]);

  const bound = control ? bots.find((b) => b.id === control.botId) : undefined;

  const add = async () => {
    if (!choice || busy) return;
    setBusy(true);
    try {
      await chatbotControlApi.bind(choice, conversationId);
      toast.success('Bot added to the group');
      setChoice('');
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not add the bot');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!control || busy) return;
    const ok = await confirmDialog({ title: 'Remove the bot?', message: 'It will stop answering in this group.', confirmText: 'Remove', tone: 'danger' });
    if (!ok) return;
    setBusy(true);
    try {
      await chatbotControlApi.unbind(control.botId, conversationId);
      toast.success('Bot removed');
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not remove the bot');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="h-12 animate-pulse rounded-ui bg-surface-2" />;

  if (control) {
    return (
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary"><Bot size={17} /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">{bound?.name ?? 'Bot'}</p>
          <p className="text-xs text-muted">Answers when @mentioned, to its own prompts and triggers.</p>
        </div>
        <Button size="sm" variant="secondary" loading={busy} disabled={busy} onClick={() => void remove()}>
          <Trash2 size={14} /> Remove
        </Button>
      </div>
    );
  }

  if (bots.length === 0) {
    return <p className="text-sm text-muted">No live bots on this account yet. Publish a bot to add it here.</p>;
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-[200px] flex-1">
        <Dropdown<string>
          label="Add a bot"
          size="sm"
          value={choice}
          onChange={setChoice}
          options={[{ value: '', label: 'Choose a bot…' }, ...bots.map((b) => ({ value: b.id, label: b.name }))]}
        />
      </div>
      <Button size="sm" loading={busy} disabled={!choice || busy} onClick={() => void add()}>
        <Plus size={14} /> Add bot
      </Button>
    </div>
  );
});

GroupBotPanel.displayName = 'GroupBotPanel';
