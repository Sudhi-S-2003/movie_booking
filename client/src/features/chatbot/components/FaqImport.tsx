import { useState } from 'react';
import { Upload, Trash2, Plus } from 'lucide-react';
import { Modal, Button, Textarea, Input, Field, IconButton, Notice } from '../../../components/ui/index.js';
import { toast } from '../../../utils/toast.js';
import { chatbotApi, errorMessage } from '../api.js';
import type { FaqEntry } from '../types.js';

const EXAMPLE = `Q: What are your opening hours?
A: Every day from 9:00 to 23:00.

Q: Can I cancel my booking?
A: Yes, up to 2 hours before the show from "My bookings".`;

/**
 * Build answers from an FAQ: paste text / upload .txt or .csv → review → add.
 * Parsing is rule-based on the server (Q:/A:, CSV columns, blank-line pairs).
 */
export const FaqImport = ({ botId, open, onClose, initial, flush, revision, onApplied }: {
  botId: string; open: boolean; onClose: () => void; initial?: FaqEntry[] | undefined;
  flush: () => Promise<void>; revision: () => number; onApplied: (r: Awaited<ReturnType<typeof chatbotApi.faqApply>>) => void;
}) => {
  const [text, setText] = useState('');
  const [entries, setEntries] = useState<FaqEntry[] | null>(initial ?? null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const parse = async (raw: string) => {
    setBusy(true);
    try {
      const r = await chatbotApi.faqParse(botId, raw);
      if (!r.entries.length) toast.error('No questions and answers found. Try the Q: / A: format.');
      else { setEntries(r.entries); setSkipped(r.skipped); }
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 200_000) { toast.error('File is too large (max 200 KB)'); return; }
    const raw = await f.text();
    setText(raw);
    await parse(raw);
  };
  const apply = async () => {
    const valid = (entries ?? []).filter((e) => e.question.trim() && e.answer.trim());
    if (!valid.length) { toast.error('Add at least one question with an answer'); return; }
    setBusy(true);
    try {
      await flush();
      const r = await chatbotApi.faqApply(botId, valid, revision());
      onApplied(r);
      toast.success(`${valid.length} answer${valid.length > 1 ? 's' : ''} added`);
      onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const upd = (i: number, patch: Partial<FaqEntry>) => setEntries((es) => es!.map((e, k) => (k === i ? { ...e, ...patch } : e)));

  return (
    <Modal open={open} onClose={onClose} size="xl" title={entries ? 'Review answers' : 'Build from FAQ'}
      description={entries ? 'Each question becomes a flow that starts when someone asks something similar.' : 'Paste your FAQ or upload a .txt / .csv file. We’ll turn it into answers you can review.'}
      footer={entries
        ? <><Button variant="ghost" onClick={() => setEntries(null)}>Back</Button><Button loading={busy} onClick={() => void apply()}>Add {entries.length} answer{entries.length === 1 ? '' : 's'}</Button></>
        : <><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!text.trim()} onClick={() => void parse(text)}>Continue</Button></>}>
      {entries ? (
        <div className="space-y-3">
          {skipped.length > 0 && <Notice tone="warning">{skipped.length} line{skipped.length > 1 ? 's' : ''} couldn’t be read and were skipped.</Notice>}
          <ul className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
            {entries.map((e, i) => (
              <li key={i} className="space-y-2 rounded-ui border border-line p-3">
                <div className="flex items-start gap-2">
                  <Field label="When someone asks" className="flex-1"><Input value={e.question} maxLength={200} onChange={(ev) => upd(i, { question: ev.target.value })} /></Field>
                  <IconButton label="Remove" className="mt-6" onClick={() => setEntries((es) => es!.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></IconButton>
                </div>
                <Field label="Reply with"><Textarea rows={2} className="min-h-0" value={e.answer} maxLength={2000} onChange={(ev) => upd(i, { answer: ev.target.value })} /></Field>
                <Field label="Also match these words" hint="Comma separated."><Input value={e.keywords.join(', ')} onChange={(ev) => upd(i, { keywords: ev.target.value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10) })} /></Field>
              </li>
            ))}
          </ul>
          <Button size="sm" variant="secondary" onClick={() => setEntries((es) => [...(es ?? []), { question: '', answer: '', keywords: [] }])}><Plus className="h-3.5 w-3.5" aria-hidden />Add another</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <Textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} aria-label="FAQ text" className="font-mono text-xs" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-ui border border-line px-3 py-1.5 text-sm text-ink hover:bg-ink/5">
              <Upload className="h-4 w-4" aria-hidden />Upload .txt or .csv
              <input type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <span className="text-xs text-muted">Works with “Q: / A:”, a CSV with question and answer columns, or question then answer separated by blank lines.</span>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default FaqImport;
