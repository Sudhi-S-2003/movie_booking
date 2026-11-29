import { useState } from 'react';
import { Plus, Trash2, MessageCircle, Workflow, Sparkles, AlertTriangle, FileUp, Pencil, Flag, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button, IconButton, Input, Dropdown, Switch } from '../../../components/ui/index.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { TRIGGER_KINDS, triggerKind, uid, withKind, NODE_META, DND_TYPE } from '../nodes.js';

import type { BotDefinition, BotFlow, BotTrigger, Issue, NodeType } from '../types.js';

/** Chips input for trigger values. */
const ValuesInput = ({ values, onChange, placeholder }: { values: string[]; onChange: (v: string[]) => void; placeholder: string }) => {
  const [draft, setDraft] = useState('');
  const add = () => {
    const parts = draft.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...values, ...parts])].slice(0, 50));
    setDraft('');
  };
  return (
    <div className="rounded-ui border border-line bg-background/60 p-1.5 focus-within:border-primary">
      <div className="flex flex-wrap gap-1">
        {values.map((v) => (
          <span key={v} className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
            {v}
            <button type="button" aria-label={`Remove ${v}`} className="opacity-70 hover:opacity-100" onClick={() => onChange(values.filter((x) => x !== v))}>×</button>
          </span>
        ))}
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={values.length ? 'Add more…' : placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !draft && values.length) onChange(values.slice(0, -1)); }}
          onBlur={add} aria-label="Add a phrase" className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-xs text-ink outline-none" />
      </div>
    </div>
  );
};

export const TriggerEditor = ({ trigger, issues, onChange, onDelete }: { trigger: BotTrigger; issues: Issue[]; onChange: (t: BotTrigger) => void; onDelete: () => void }) => {
  const [advanced, setAdvanced] = useState(trigger.type === 'pattern' || trigger.priority !== 0);
  const kinds = TRIGGER_KINDS.filter((k) => !k.advanced || advanced || trigger.type === 'pattern');
  const kind = TRIGGER_KINDS.find((k) => k.value === triggerKind(trigger));
  const mine = issues.filter((i) => i.triggerId === trigger.id);
  return (
    <div className="space-y-2 rounded-ui border border-line bg-surface p-2.5">
      <div className="flex items-center gap-1">
        <Dropdown size="sm" label="Match type" className="flex-1" value={triggerKind(trigger)} onChange={(v) => onChange(withKind(trigger, v))} options={kinds.map((k) => ({ value: k.value, label: k.label }))} />
        <IconButton size="sm" label="Remove" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></IconButton>
      </div>
      <ValuesInput values={trigger.values} onChange={(values) => onChange({ ...trigger, values })} placeholder={trigger.type === 'pattern' ? '^order\\s*\\d+$' : 'e.g. refund, cancel my booking'} />
      <p className="text-[11px] text-muted">{kind?.help} Press Enter after each phrase.</p>
      {mine.map((i, k) => <p key={k} className={`flex items-start gap-1 text-[11px] ${i.level === 'error' ? 'text-rose-500' : 'text-amber-600'}`}><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />{i.message}</p>)}
      {advanced ? (
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <label className="flex items-center gap-1">Priority
            <input type="number" min={0} max={100} value={trigger.priority} onChange={(e) => onChange({ ...trigger, priority: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} className="w-14 rounded border border-line bg-transparent px-1 py-0.5" />
          </label>
          <span>Higher wins when two match.</span>
        </div>
      ) : <button type="button" className="text-[11px] text-muted underline-offset-2 hover:underline" onClick={() => setAdvanced(true)}>Advanced</button>}
      {!trigger.enabled && <Switch checked={false} onChange={(enabled) => onChange({ ...trigger, enabled })} label="Turned off" />}
    </div>
  );
};

/** The Start "step": when this flow begins (welcome and/or phrases). */
export const StartInspector = ({ def, flow, issues, update, onClose }: {
  def: BotDefinition; flow: BotFlow; issues: Issue[]; update: (fn: (d: BotDefinition) => BotDefinition) => void; onClose?: () => void;
}) => {
  const triggers = def.triggers.filter((t) => t.flowId === flow.id);
  const setTrigger = (t: BotTrigger) => update((d) => ({ ...d, triggers: d.triggers.map((x) => (x.id === t.id ? t : x)) }));
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary"><Flag className="h-4 w-4" aria-hidden /></span>
        <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold text-ink">Start of “{flow.name}”</h2><p className="text-xs text-muted">Choose when this flow begins.</p></div>
        {onClose && <IconButton label="Close" onClick={onClose}><X className="h-4 w-4" /></IconButton>}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <Switch checked={def.settings.welcomeFlowId === flow.id} onChange={(on) => update((d) => ({ ...d, settings: { ...d.settings, welcomeFlowId: on ? flow.id : undefined } }))}
          label="When someone messages for the first time" description="The welcome flow. Only one flow can be the welcome." />
        <div className="flex items-center gap-1.5 pt-1 text-sm font-medium text-ink"><MessageCircle className="h-4 w-4 text-primary" aria-hidden />When someone says…</div>
        {triggers.length === 0 && <p className="text-xs text-muted">Add the words or questions that should start this flow. Similar wording and small typos match too.</p>}
        {triggers.map((t) => <TriggerEditor key={t.id} trigger={t} issues={issues} onChange={setTrigger} onDelete={() => update((d) => ({ ...d, triggers: d.triggers.filter((x) => x.id !== t.id) }))} />)}
        <Button size="sm" variant="secondary" block onClick={() => update((d) => ({ ...d, triggers: [...d.triggers, { id: uid('t'), type: 'phrases', values: [], flowId: flow.id, priority: 0, enabled: true }] }))}>
          <Plus className="h-3.5 w-3.5" aria-hidden />Add phrases
        </Button>
      </div>
    </div>
  );
};

/** Left panel: flows + step palette (click to add, or drag onto the canvas). Collapses to an icon rail. */
export const FlowSidebar = ({ def, flowId, issues, collapsed, onToggle, onSelectFlow, update, onImportFaq, onAddStep }: {
  def: BotDefinition; flowId: string | null; issues: Issue[]; collapsed: boolean; onToggle: () => void;
  onSelectFlow: (id: string) => void; update: (fn: (d: BotDefinition) => BotDefinition) => void; onImportFaq: () => void; onAddStep: (t: NodeType) => void;
}) => {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  const errorsIn = (id: string) => issues.filter((i) => i.level === 'error' && (i.flowId === id || def.triggers.some((t) => t.id === i.triggerId && t.flowId === id))).length;

  const addFlow = () => {
    const f: BotFlow = { id: uid('f'), name: `New flow ${def.flows.length + 1}`, startNodeId: '', nodes: [] };
    update((d) => ({ ...d, flows: [...d.flows, f] }));
    onSelectFlow(f.id);
    setRenaming(f.id);
  };
  const deleteFlow = async (f: BotFlow) => {
    if (!(await confirmDialog({ title: `Delete “${f.name}”?`, message: 'Its steps and the phrases that start it are removed.', confirmText: 'Delete', tone: 'danger' }))) return;
    update((d) => ({
      ...d,
      flows: d.flows.filter((x) => x.id !== f.id),
      triggers: d.triggers.filter((t) => t.flowId !== f.id),
      settings: { ...d.settings, ...(d.settings.welcomeFlowId === f.id ? { welcomeFlowId: undefined } : {}) },
    }));
    const next = def.flows.find((x) => x.id !== f.id);
    if (next) onSelectFlow(next.id);
  };
  const drag = (t: NodeType) => (e: React.DragEvent) => { e.dataTransfer.setData(DND_TYPE, t); e.dataTransfer.effectAllowed = 'copy'; };

  if (collapsed) {
    return (
      <div className="flex h-full flex-col items-center gap-1 py-2">
        <IconButton label="Show flows and steps" onClick={onToggle}><PanelLeftOpen className="h-4 w-4" /></IconButton>
        <span className="my-1 h-px w-6 bg-line" />
        {(Object.keys(NODE_META) as NodeType[]).filter((t) => !NODE_META[t].advanced).map((t) => {
          const M = NODE_META[t];
          return (
            <button key={t} title={M.label} aria-label={`Add: ${M.label}`} draggable onDragStart={drag(t)} onClick={() => onAddStep(t)}
              className={`flex h-8 w-8 items-center justify-center rounded-md ${M.tone} hover:opacity-80`}>
              <M.icon className="h-4 w-4" aria-hidden />
            </button>
          );
        })}
      </div>
    );
  }

  const steps = (Object.keys(NODE_META) as NodeType[]).filter((t) => {
    const M = NODE_META[t];
    if (q) return `${M.label} ${M.help}`.toLowerCase().includes(q.toLowerCase());
    return more || !M.advanced;
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Flows</h2>
        <div className="flex gap-0.5">
          <IconButton size="sm" label="Build from FAQ" onClick={onImportFaq}><FileUp className="h-4 w-4" /></IconButton>
          <IconButton size="sm" label="New flow" onClick={addFlow}><Plus className="h-4 w-4" /></IconButton>
          <IconButton size="sm" label="Collapse panel" onClick={onToggle}><PanelLeftClose className="h-4 w-4" /></IconButton>
        </div>
      </div>
      <nav aria-label="Flows" className="max-h-[45%] overflow-y-auto px-2 pb-2">
        {def.flows.length === 0 && <p className="px-2 py-1 text-xs text-muted">No flows yet — add one with +.</p>}
        {def.flows.map((f) => (
          <div key={f.id} className={`group flex items-center gap-2 rounded-ui px-2 py-1.5 text-sm ${f.id === flowId ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-ink/5'}`}>
            {def.settings.welcomeFlowId === f.id ? <Sparkles className="h-3.5 w-3.5 shrink-0" aria-label="Welcome flow" /> : <Workflow className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />}
            {renaming === f.id ? (
              <Input autoFocus defaultValue={f.name} maxLength={60} className="h-7 py-1 text-sm"
                onBlur={(e) => { const name = e.target.value.trim() || f.name; update((d) => ({ ...d, flows: d.flows.map((x) => (x.id === f.id ? { ...x, name } : x)) })); setRenaming(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur(); }} />
            ) : (
              <button className="flex-1 truncate text-left" onClick={() => onSelectFlow(f.id)} onDoubleClick={() => setRenaming(f.id)} aria-current={f.id === flowId}>{f.name}</button>
            )}
            {errorsIn(f.id) > 0 && <span className="rounded-full bg-rose-500/15 px-1.5 text-[10px] font-semibold text-rose-500" aria-label={`${errorsIn(f.id)} problems`}>{errorsIn(f.id)}</span>}
            <span className="hidden gap-0.5 group-hover:flex group-focus-within:flex">
              <IconButton size="sm" label={`Rename ${f.name}`} onClick={() => setRenaming(f.id)}><Pencil className="h-3 w-3" /></IconButton>
              <IconButton size="sm" label={`Delete ${f.name}`} onClick={() => void deleteFlow(f)}><Trash2 className="h-3 w-3" /></IconButton>
            </span>
          </div>
        ))}
      </nav>

      <section aria-labelledby="steps-h" className="flex min-h-0 flex-1 flex-col border-t border-line">
        <div className="px-3 pb-2 pt-3">
          <h2 id="steps-h" className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Steps</h2>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search steps…" aria-label="Search steps"
            className="w-full rounded-ui border border-line bg-background/60 px-2.5 py-1.5 text-xs text-ink outline-none focus:border-primary" />
        </div>
        <ul className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {steps.map((t) => {
            const M = NODE_META[t];
            return (
              <li key={t}>
                <button draggable onDragStart={drag(t)} onClick={() => onAddStep(t)}
                  className="flex w-full cursor-grab items-center gap-2.5 rounded-ui border border-transparent px-2 py-1.5 text-left hover:border-line hover:bg-surface active:cursor-grabbing">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${M.tone}`}><M.icon className="h-3.5 w-3.5" aria-hidden /></span>
                  <span className="min-w-0"><span className="block truncate text-xs font-medium text-ink">{M.label}</span><span className="block truncate text-[11px] text-muted">{M.help}</span></span>
                </button>
              </li>
            );
          })}
          {!q && <li><button className="px-2 pt-1 text-[11px] text-muted hover:text-ink hover:underline" onClick={() => setMore((m) => !m)}>{more ? 'Fewer steps' : 'More steps (advanced)'}</button></li>}
        </ul>
      </section>
    </div>
  );
};

export default FlowSidebar;
