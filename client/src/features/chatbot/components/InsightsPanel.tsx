import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lightbulb, AlertTriangle, ThumbsUp, MessageSquarePlus, ArrowRight } from 'lucide-react';
import { Panel, StatCard, Grid, QueryState, SegmentedControl, Button, EmptyState } from '../../../components/ui/index.js';
import { chatbotApi } from '../api.js';
import { NODE_META } from '../nodes.js';
import type { BotDefinition } from '../types.js';

const ICON = { tip: Lightbulb, warning: AlertTriangle, good: ThumbsUp };
const TONE = { tip: 'text-primary bg-primary/10', warning: 'text-amber-600 bg-amber-500/10', good: 'text-emerald-600 bg-emerald-500/10' };

export const InsightsPanel = ({ botId, def, onCreateAnswer, onOpenNode }: {
  botId: string; def: BotDefinition;
  onCreateAnswer: (text: string) => void;
  onOpenNode: (flowId: string, nodeId: string) => void;
}) => {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['chatbot-insights', botId, days], queryFn: () => chatbotApi.insights(botId, days) });
  const a = q.data?.analytics;
  const triggerLabel = (id: string) => (id === 'welcome' ? 'First message (welcome)' : id === 'fallback' ? 'Not understood' : def.triggers.find((t) => t.id === id)?.values[0] ?? 'Removed phrase');
  const nodeLabel = (flowId: string | null, nodeId: string | null) => {
    const f = def.flows.find((x) => x.id === flowId);
    const n = f?.nodes.find((x) => x.id === nodeId);
    return n ? `${f!.name} · ${NODE_META[n.type].label}` : 'A removed step';
  };
  const max = Math.max(1, ...(a?.daily ?? []).map((d) => d.runs));

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <div className="flex justify-end">
        <SegmentedControl label="Period" size="sm" value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />
      </div>
      <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {a && (<>
          <Grid cols={4}>
            <StatCard label="Conversations" value={a.conversations} hint={`${a.runs} bot runs`} />
            <StatCard label="Finished" value={`${a.completionRate}%`} tone={a.completionRate >= 60 ? 'good' : a.runs ? 'warn' : 'default'} hint="Completed or handed over" />
            <StatCard label="Handed over" value={a.handoffs} />
            <StatCard label="Replies sent" value={a.replies} hint="Billed per reply" />
          </Grid>

          <Panel title="What to improve" description="Suggestions based on how people use your bot.">
            {q.data!.insights.length === 0 ? <p className="text-sm text-muted">No suggestions yet — keep an eye here once people start chatting.</p> : (
              <ul className="space-y-2">
                {q.data!.insights.map((i, k) => {
                  const Icon = ICON[i.level];
                  return (
                    <li key={k} className="flex items-start gap-3 rounded-ui border border-line p-3">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${TONE[i.level]}`}><Icon className="h-4 w-4" aria-hidden /></span>
                      <p className="flex-1 text-sm text-ink">{i.text}</p>
                      {i.action?.kind === 'create_answer' && <Button size="sm" variant="secondary" onClick={() => onCreateAnswer((i.action as { text: string }).text)}><MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />Add answer</Button>}
                      {i.action?.kind === 'open_node' && <Button size="sm" variant="ghost" onClick={() => { const x = i.action as { flowId: string; nodeId: string }; onOpenNode(x.flowId, x.nodeId); }}>Open step<ArrowRight className="h-3.5 w-3.5" aria-hidden /></Button>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {a.runs === 0 ? <EmptyState title="No conversations yet" description="Publish the bot and turn on a channel; stats appear here." /> : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Conversations per day">
                <div className="flex h-32 items-end gap-1" role="img" aria-label="Conversations per day">
                  {a.daily.map((d) => <div key={d.date} title={`${d.date}: ${d.runs}`} className="flex-1 rounded-t bg-primary/70 transition-all" style={{ height: `${(d.runs / max) * 100}%` }} />)}
                </div>
              </Panel>
              <Panel title="How conversations start">
                <ul className="space-y-1.5 text-sm">{a.topTriggers.map((t) => <li key={t.triggerId} className="flex justify-between gap-2"><span className="truncate">{triggerLabel(t.triggerId)}</span><span className="text-muted">{t.count}</span></li>)}</ul>
              </Panel>
              <Panel title="Where people leave">
                {a.dropoff.length === 0 ? <p className="text-sm text-muted">Nobody left mid-conversation. 🎉</p> : (
                  <ul className="space-y-1.5 text-sm">{a.dropoff.map((d, k) => (
                    <li key={k} className="flex items-center justify-between gap-2">
                      <button className="truncate text-left hover:text-primary" onClick={() => d.flowId && d.nodeId && onOpenNode(d.flowId, d.nodeId)}>{nodeLabel(d.flowId, d.nodeId)}</button>
                      <span className="text-muted">{d.count}</span>
                    </li>))}
                  </ul>
                )}
              </Panel>
              <Panel title="Messages the bot didn’t understand">
                {q.data!.unmatched.length === 0 ? <p className="text-sm text-muted">Everything matched.</p> : (
                  <ul className="space-y-1.5 text-sm">{q.data!.unmatched.map((u) => (
                    <li key={u.text} className="flex items-center justify-between gap-2">
                      <span className="truncate">“{u.text}”</span>
                      <span className="flex items-center gap-2 text-muted">{u.count}<Button size="sm" variant="ghost" onClick={() => onCreateAnswer(u.text)}>Answer</Button></span>
                    </li>))}
                  </ul>
                )}
              </Panel>
            </div>
          )}
        </>)}
      </QueryState>
    </div>
  );
};

export default InsightsPanel;
