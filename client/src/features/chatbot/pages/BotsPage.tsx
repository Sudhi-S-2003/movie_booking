import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Bot as BotIcon, Plus, MoreHorizontal, Copy, Pause, Play, Trash2, Pencil, FileText, Users, CalendarCheck, LifeBuoy, Sparkles } from 'lucide-react';
import { PageHeader, PageContainer, Button, SearchInput, SegmentedControl, Badge, EmptyState, QueryState, Menu, IconButton, Modal, Field, Input, Avatar, Pager } from '../../../components/ui/index.js';
import { toast } from '../../../utils/toast.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { chatbotApi, errorMessage } from '../api.js';
import type { Bot, TemplateKey } from '../types.js';

const STARTERS: { key: TemplateKey; name: string; text: string; icon: typeof BotIcon }[] = [
  { key: 'blank', name: 'Blank', text: 'A welcome message to build on.', icon: Sparkles },
  { key: 'faq', name: 'FAQ', text: 'Answers common questions and suggests close matches.', icon: FileText },
  { key: 'lead', name: 'Lead capture', text: 'Asks for name and email, then alerts your team.', icon: Users },
  { key: 'booking', name: 'Booking help', text: 'Showtimes, refunds and a hand-over to support.', icon: CalendarCheck },
  { key: 'support', name: 'Support triage', text: 'Sorts the problem and opens a ticket.', icon: LifeBuoy },
];

const STATUS_LABEL: Record<Bot['status'], string> = { draft: 'Not published', live: 'Live', paused: 'Paused' };
const statusBadge = (s: Bot['status']) => <Badge value={s === 'live' ? 'active' : s === 'paused' ? 'suspended' : 'draft'} label={STATUS_LABEL[s]} />;
const channelText = (b: Bot) => [b.channels.inApp && 'In-app chat', b.channels.widget && 'Website', b.channels.api && 'API'].filter(Boolean).join(' · ') || 'No channel';
const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

export const CreateBotModal = ({ open, onClose, initial = 'blank' }: { open: boolean; onClose: () => void; initial?: TemplateKey }) => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [template, setTemplate] = useState<TemplateKey>(initial);
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => chatbotApi.create({ name: name.trim() || STARTERS.find((s) => s.key === template)!.name + ' bot', template }),
    onSuccess: (bot) => { void qc.invalidateQueries({ queryKey: ['chatbots'] }); onClose(); navigate(bot.id); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal open={open} onClose={onClose} size="lg" title="New bot" description="Pick a starting point. You can change everything afterwards."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={create.isPending} onClick={() => create.mutate()}>Create bot</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-4">
        <div role="radiogroup" aria-label="Starting point" className="grid gap-2 sm:grid-cols-2">
          {STARTERS.map((s) => (
            <button key={s.key} type="button" role="radio" aria-checked={template === s.key} onClick={() => setTemplate(s.key)}
              className={`flex items-start gap-3 rounded-ui border p-3 text-left transition-colors ${template === s.key ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'border-line hover:bg-ink/[0.03]'}`}>
              <s.icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span><span className="block text-sm font-medium text-ink">{s.name}</span><span className="block text-xs text-muted">{s.text}</span></span>
            </button>
          ))}
        </div>
        <Field label="Name" hint="Shown to people in the chat. Leave empty to use the starter name.">
          <Input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={`${STARTERS.find((s) => s.key === template)!.name} bot`} />
        </Field>
      </form>
    </Modal>
  );
};

export const BotsPage = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | Bot['status']>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState<TemplateKey | null>(null);
  const list = useQuery({ queryKey: ['chatbots', q, status, page], queryFn: () => chatbotApi.list({ ...(q ? { q } : {}), ...(status ? { status } : {}), page }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['chatbots'] });
  const act = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); toast.success(done); void refresh(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const items = list.data?.items ?? [];
  const filtered = !!q || !!status;

  return (
    <PageContainer>
      <PageHeader title="Chatbots" description="Answer common questions automatically and hand over to your team when needed."
        actions={<Button onClick={() => setCreating('blank')}><Plus className="h-4 w-4" aria-hidden /> New bot</Button>} />
      {(items.length > 0 || filtered) && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search bots" label="Search bots" className="sm:max-w-xs" />
          <SegmentedControl label="Filter by status" size="sm" value={status} onChange={(v) => { setStatus(v); setPage(1); }}
            options={[{ value: '', label: 'All' }, { value: 'live', label: 'Live' }, { value: 'paused', label: 'Paused' }, { value: 'draft', label: 'Not published' }]} />
        </div>
      )}
      <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        {items.length === 0 ? (
          filtered ? <EmptyState icon={<BotIcon />} title="No bots match" description="Try another search or filter." /> : (
            <div className="space-y-4">
              <EmptyState icon={<BotIcon />} title="Create your first bot" description="Start from a ready-made bot — it works right away, and you can test it before anyone sees it." />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {STARTERS.map((s, i) => (
                  <motion.button key={s.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                    onClick={() => setCreating(s.key)} className="rounded-ui border border-line bg-surface p-4 text-left transition-colors hover:border-primary/50 hover:bg-primary/[0.03]">
                    <s.icon className="mb-2 h-5 w-5 text-primary" aria-hidden />
                    <div className="text-sm font-semibold text-ink">{s.name}</div>
                    <div className="text-xs text-muted">{s.text}</div>
                  </motion.button>
                ))}
              </div>
            </div>
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((b, i) => (
              <motion.div key={b.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.03 }}
                className="group relative flex flex-col rounded-ui border border-line bg-surface p-4 transition-colors hover:border-primary/40">
                <button className="absolute inset-0 rounded-ui" aria-label={`Open ${b.name}`} onClick={() => navigate(b.id)} />
                <div className="flex items-start gap-3">
                  <Avatar name={b.name} src={b.avatarUrl || null} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{b.name}</div>
                    <div className="truncate text-xs text-muted">{b.description || channelText(b)}</div>
                  </div>
                  <div className="relative z-10">
                    <Menu label={`Actions for ${b.name}`} trigger={(p) => <IconButton label="More actions" {...p}><MoreHorizontal className="h-4 w-4" /></IconButton>}
                      items={[
                        { label: 'Open editor', icon: <Pencil className="h-4 w-4" />, onSelect: () => navigate(b.id) },
                        { label: 'Duplicate', icon: <Copy className="h-4 w-4" />, onSelect: () => void act(() => chatbotApi.duplicate(b.id), 'Bot duplicated') },
                        ...(b.status === 'live' ? [{ label: 'Pause', icon: <Pause className="h-4 w-4" />, onSelect: () => void act(() => chatbotApi.pause(b.id), 'Bot paused') }] : []),
                        ...(b.status === 'paused' ? [{ label: 'Turn back on', icon: <Play className="h-4 w-4" />, onSelect: () => void act(() => chatbotApi.resume(b.id), 'Bot is live') }] : []),
                        { label: 'Delete', danger: true, icon: <Trash2 className="h-4 w-4" />, onSelect: () => void (async () => {
                          if (await confirmDialog({ title: `Delete “${b.name}”?`, message: 'The bot, its versions and its stats are removed. This cannot be undone.', confirmText: 'Delete', tone: 'danger' }))
                            await act(() => chatbotApi.remove(b.id), 'Bot deleted');
                        })() },
                      ]} />
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 text-xs text-muted">
                  {statusBadge(b.status)}
                  <span className="truncate">{channelText(b)} · edited {ago(b.updatedAt)}</span>
                </div>
              </motion.div>
            ))}
          </div>
        )}
        {(list.data?.pages ?? 1) > 1 && <div className="mt-4"><Pager page={page} totalPages={list.data!.pages} onChange={setPage} /></div>}
      </QueryState>
      {creating && <CreateBotModal open onClose={() => setCreating(null)} initial={creating} />}
    </PageContainer>
  );
};

export default BotsPage;
