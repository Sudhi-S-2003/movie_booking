import { useId, useState, type ReactNode } from 'react';
import { Plus, Trash2, Flag, ChevronDown, X } from 'lucide-react';
import { Field, Input, Textarea, Button, IconButton, Dropdown, Notice, Switch } from '../../../components/ui/index.js';
import { NODE_META, uid, knownVariables, SYSTEM_VARS } from '../nodes.js';
import type { BotDefinition, BotFlow, BotNode, Issue, NodeOf, Validation, ConditionOp } from '../types.js';

const VALIDATIONS: { value: Validation; label: string }[] = [
  { value: 'text', label: 'Any text' }, { value: 'email', label: 'Email address' }, { value: 'phone', label: 'Phone number' },
  { value: 'number', label: 'Number' }, { value: 'date', label: 'Date' }, { value: 'choice', label: 'One of a list' },
];
const OPS: { value: ConditionOp; label: string }[] = [
  { value: 'eq', label: 'is' }, { value: 'neq', label: 'is not' }, { value: 'contains', label: 'contains' },
  { value: 'gt', label: 'is more than' }, { value: 'lt', label: 'is less than' }, { value: 'exists', label: 'has a value' }, { value: 'not_exists', label: 'is empty' },
];

export const Disclosure = ({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="rounded-ui border border-line">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted hover:text-ink">
        {title}<ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && <div id={id} className="space-y-3 border-t border-line p-3">{children}</div>}
    </div>
  );
};

/** Variable name input with suggestions from the bot. */
const VarInput = ({ value, onChange, def, placeholder = 'e.g. email', allowSystem = false }: { value: string; onChange: (v: string) => void; def: BotDefinition; placeholder?: string; allowSystem?: boolean }) => {
  const list = useId();
  return (
    <>
      <Input value={value} list={list} placeholder={placeholder} onChange={(e) => onChange(allowSystem ? e.target.value.trim() : e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))} />
      <datalist id={list}>{[...knownVariables(def), ...(allowSystem ? SYSTEM_VARS : [])].map((v) => <option key={v} value={v} />)}</datalist>
    </>
  );
};

const TextWithVars = ({ value, onChange, def, label, hint, rows = 3, placeholder }: { value: string; onChange: (v: string) => void; def: BotDefinition; label: string; hint?: string; rows?: number; placeholder?: string }) => {
  const vars = [...SYSTEM_VARS.slice(0, 2), ...knownVariables(def)].slice(0, 8);
  return (
    <Field label={label} hint={hint ?? 'Insert saved answers with {{name}}.'}>
      <Textarea rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="min-h-0" />
      {vars.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1" aria-label="Insert a variable">
          {vars.map((v) => (
            <button key={v} type="button" onClick={() => onChange(`${value}{{${v}}}`)} className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted hover:border-primary hover:text-primary">{`{{${v}}}`}</button>
          ))}
        </div>
      )}
    </Field>
  );
};

export const NodeInspector = ({ node, flow, def, issues, onChange, onDelete, onMakeStart, onClose }: {
  node: BotNode; flow: BotFlow; def: BotDefinition; issues: Issue[];
  onChange: (n: BotNode) => void; onDelete: () => void; onMakeStart: () => void; onClose?: () => void;
}) => {
  const meta = NODE_META[node.type];
  const set = <K extends NodeOf<typeof node.type>['data']>(patch: Partial<K>) => onChange({ ...node, data: { ...node.data, ...patch } } as BotNode);
  const mine = issues.filter((i) => i.nodeId === node.id && i.flowId === flow.id);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className={`flex h-7 w-7 items-center justify-center rounded-md ${meta.tone}`}><meta.icon className="h-4 w-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-ink">{meta.label}</h2>
          <p className="truncate text-xs text-muted">{meta.help}</p>
        </div>
        {onClose && <IconButton label="Close" onClick={onClose}><X className="h-4 w-4" /></IconButton>}
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {mine.map((i, k) => <Notice key={k} tone={i.level === 'error' ? 'error' : 'warning'}>{i.message}</Notice>)}
        {renderForm(node, def, set)}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        {flow.startNodeId === node.id
          ? <span className="flex items-center gap-1 text-xs text-primary"><Flag className="h-3.5 w-3.5" aria-hidden />Flow starts here</span>
          : <Button size="sm" variant="ghost" onClick={onMakeStart}><Flag className="h-3.5 w-3.5" aria-hidden />Start flow here</Button>}
        <Button size="sm" variant="danger" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" aria-hidden />Delete step</Button>
      </div>
    </div>
  );
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const renderForm = (node: BotNode, def: BotDefinition, set: (p: any) => void) => {
  switch (node.type) {
    case 'message': {
      const d = node.data;
      return (<>
        <TextWithVars label="Message" value={d.text} onChange={(text) => set({ text })} def={def} rows={4} placeholder="Hi {{user.name}}! How can I help?" />
        <Disclosure title="Image, file and typing delay">
          <Field label="Image or file link" hint="A public https link."><Input value={d.mediaUrl ?? ''} placeholder="https://…" onChange={(e) => set({ mediaUrl: e.target.value || undefined })} /></Field>
          {d.mediaUrl && <Dropdown label="Attachment type" value={d.mediaType ?? 'image'} onChange={(mediaType) => set({ mediaType })} options={[{ value: 'image', label: 'Image' }, { value: 'file', label: 'File' }]} />}
          <Field label="Show “typing…” first" hint="Seconds (0–3). Makes replies feel natural.">
            <Input type="number" min={0} max={3} step={0.5} value={(d.delayMs ?? 0) / 1000} onChange={(e) => set({ delayMs: Math.round(Math.min(3, Math.max(0, Number(e.target.value))) * 1000) || undefined })} />
          </Field>
        </Disclosure>
      </>);
    }
    case 'buttons': {
      const d = node.data;
      const upd = (i: number, patch: Partial<(typeof d.buttons)[number]>) => set({ buttons: d.buttons.map((b, k) => (k === i ? { ...b, ...patch } : b)) });
      return (<>
        <TextWithVars label="Question to show" value={d.text} onChange={(text) => set({ text })} def={def} rows={2} />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">Choices</legend>
          {d.buttons.map((b, i) => (
            <div key={b.id} className="flex items-center gap-2">
              <Input aria-label={`Choice ${i + 1}`} value={b.label} maxLength={40} onChange={(e) => upd(i, { label: e.target.value })} />
              <IconButton label={`Remove choice ${i + 1}`} onClick={() => set({ buttons: d.buttons.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></IconButton>
            </div>
          ))}
          {d.buttons.length < 10 && <Button size="sm" variant="secondary" onClick={() => set({ buttons: [...d.buttons, { id: uid('b'), label: `Option ${d.buttons.length + 1}` }] })}><Plus className="h-3.5 w-3.5" aria-hidden />Add choice</Button>}
          <p className="text-xs text-muted">Connect each choice to the next step on the canvas.</p>
        </fieldset>
        <Disclosure title="More options">
          <Field label="Remember the choice as" hint="Optional. Use it later as {{name}}."><VarInput value={d.saveAs ?? ''} onChange={(v) => set({ saveAs: v || undefined })} def={def} placeholder="e.g. topic" /></Field>
          {d.buttons.map((b, i) => (
            <Field key={b.id} label={`“${b.label}” opens a link instead`} hint="Optional https link."><Input value={b.url ?? ''} placeholder="https://…" onChange={(e) => upd(i, { url: e.target.value || undefined })} /></Field>
          ))}
        </Disclosure>
      </>);
    }
    case 'question': {
      const d = node.data;
      return (<>
        <TextWithVars label="Question" value={d.text} onChange={(text) => set({ text })} def={def} rows={2} />
        <Field label="Save the answer as" hint="Use it later as {{name}}."><VarInput value={d.variable} onChange={(variable) => set({ variable })} def={def} /></Field>
        <Dropdown label="Expected answer" value={d.validation} onChange={(validation) => set({ validation })} options={VALIDATIONS} />
        {d.validation === 'choice' && (
          <Field label="Allowed answers" hint="One per line. Shown as quick replies.">
            <Textarea rows={3} className="min-h-0" value={(d.choices ?? []).join('\n')} onChange={(e) => set({ choices: e.target.value.split('\n').map((s) => s.trimStart()).filter((s, i, a) => s || i === a.length - 1).slice(0, 20) })} />
          </Field>
        )}
        <Disclosure title="If the answer isn’t valid">
          <Field label="Reply with"><Input value={d.errorText} onChange={(e) => set({ errorText: e.target.value })} /></Field>
          <Field label="Attempts before giving up" hint="Then follows “Gave up” (or the fallback)."><Input type="number" min={0} max={5} value={d.retries} onChange={(e) => set({ retries: Math.min(5, Math.max(0, Number(e.target.value) || 0)) })} /></Field>
        </Disclosure>
      </>);
    }
    case 'condition': {
      const d = node.data;
      const upd = (i: number, patch: Partial<(typeof d.rules)[number]>) => set({ rules: d.rules.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
      return (<>
        <p className="text-xs text-muted">Rules are checked from top to bottom; the first one that matches wins. Connect each rule on the canvas.</p>
        {d.rules.map((r, i) => (
          <div key={r.id} className="space-y-2 rounded-ui border border-line p-3">
            <div className="flex items-center justify-between text-xs font-medium text-muted">Rule {i + 1}
              <IconButton label={`Remove rule ${i + 1}`} size="sm" onClick={() => set({ rules: d.rules.filter((_, k) => k !== i) })}><Trash2 className="h-3.5 w-3.5" /></IconButton></div>
            <Field label="If"><VarInput value={r.variable} onChange={(variable) => upd(i, { variable })} def={def} allowSystem /></Field>
            <Dropdown label="Comparison" value={r.op} onChange={(op) => upd(i, { op })} options={OPS} />
            {r.op !== 'exists' && r.op !== 'not_exists' && <Field label="Value"><Input value={r.value} onChange={(e) => upd(i, { value: e.target.value })} /></Field>}
          </div>
        ))}
        {d.rules.length < 10 && <Button size="sm" variant="secondary" onClick={() => set({ rules: [...d.rules, { id: uid('r'), variable: '', op: 'eq', value: '' }] })}><Plus className="h-3.5 w-3.5" aria-hidden />Add rule</Button>}
      </>);
    }
    case 'set': {
      const d = node.data;
      return (<>
        {d.assignments.map((a, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <Field label="Name"><VarInput value={a.variable} onChange={(variable) => set({ assignments: d.assignments.map((x, k) => (k === i ? { ...x, variable } : x)) })} def={def} /></Field>
            <Field label="Value"><Input value={a.value} onChange={(e) => set({ assignments: d.assignments.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)) })} /></Field>
            <IconButton label="Remove" onClick={() => set({ assignments: d.assignments.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></IconButton>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => set({ assignments: [...d.assignments, { variable: '', value: '' }] })}><Plus className="h-3.5 w-3.5" aria-hidden />Add value</Button>
      </>);
    }
    case 'api': {
      const d = node.data;
      return (<>
        <Dropdown label="Method" value={d.method} onChange={(method) => set({ method })} options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} />
        <Field label="URL" hint="HTTPS only. Private/internal addresses are blocked."><Input value={d.url} onChange={(e) => set({ url: e.target.value })} /></Field>
        <Field label="Headers" hint="One per line: Name: value. Use {{secret.NAME}} for keys stored in Settings.">
          <Textarea rows={2} className="min-h-0 font-mono text-xs" value={d.headers.map((h) => `${h.key}: ${h.value}`).join('\n')}
            onChange={(e) => set({ headers: e.target.value.split('\n').filter(Boolean).slice(0, 10).map((l) => { const [k, ...v] = l.split(':'); return { key: (k ?? '').trim(), value: v.join(':').trim() }; }) })} />
        </Field>
        {d.method === 'POST' && <Field label="Body (JSON)"><Textarea rows={3} className="min-h-0 font-mono text-xs" value={d.body ?? ''} onChange={(e) => set({ body: e.target.value || undefined })} /></Field>}
        <Field label="Save from the response" hint="One per line: variable = path (e.g. status = order.status).">
          <Textarea rows={2} className="min-h-0 font-mono text-xs" value={d.map.map((m) => `${m.variable} = ${m.path}`).join('\n')}
            onChange={(e) => set({ map: e.target.value.split('\n').filter(Boolean).slice(0, 20).map((l) => { const [v, ...p] = l.split('='); return { variable: (v ?? '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'), path: p.join('=').trim() }; }) })} />
        </Field>
        <Field label="Timeout (seconds)"><Input type="number" min={1} max={8} value={d.timeoutMs / 1000} onChange={(e) => set({ timeoutMs: Math.round(Math.min(8, Math.max(0.5, Number(e.target.value) || 5)) * 1000) })} /></Field>
      </>);
    }
    case 'handoff': {
      const d = node.data;
      return (<>
        <TextWithVars label="Message before handing over" value={d.message} onChange={(message) => set({ message })} def={def} rows={2} hint="Leave empty to use the default from Settings." />
        <Dropdown label="Hand over by" value={d.target ?? ''} onChange={(v) => set({ target: v || undefined })}
          options={[{ value: '', label: `Default (${def.settings.handoff.target === 'ticket' ? 'open a support ticket' : 'let the team reply in the chat'})` }, { value: 'ticket', label: 'Opening a support ticket' }, { value: 'member', label: 'Letting the team reply in the chat' }]} />
      </>);
    }
    case 'jump':
      return <Dropdown label="Continue in" value={node.data.flowId} onChange={(flowId) => set({ flowId })} placeholder="Choose a flow" options={def.flows.map((f) => ({ value: f.id, label: f.name }))} />;
    case 'end':
      return (<>
        <TextWithVars label="Goodbye message" value={node.data.message ?? ''} onChange={(message) => set({ message: message || undefined })} def={def} rows={2} hint="Optional." />
        <Switch checked={node.data.offerMenu !== false} onChange={(v) => set({ offerMenu: v ? undefined : false })} label="Offer the main menu afterwards" description="Asks “Anything else?” with your main choices (if turned on in Settings)." />
      </>);
  }
};

export default NodeInspector;
