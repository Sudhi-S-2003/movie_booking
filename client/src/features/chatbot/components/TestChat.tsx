import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RotateCcw, Send, ChevronDown, Bot as BotIcon, UserRound } from 'lucide-react';
import { IconButton, Button } from '../../../components/ui/index.js';
import { errorMessage } from '../api.js';
import type { BotOutput, RunState, TurnResult } from '../types.js';

interface Line { id: number; from: 'user' | 'bot' | 'note'; text: string; out?: BotOutput }

const OUTCOME_NOTE: Partial<Record<TurnResult['outcome'], string>> = {
  completed: 'Conversation finished — the next message starts fresh.',
  handoff: 'Handed over to a person (in a real chat a ticket is opened or your team takes over).',
  step_limit: 'Stopped: this flow loops without asking anything.',
};

/**
 * Chat simulator for the draft (or a preview link). Nothing is sent to real
 * chats or billed. Reports the active step so the canvas can highlight it.
 */
export const TestChat = ({ run, onActive, title = 'Test your bot', compact = false }: {
  run: (input: string, state: RunState | null, firstContact: boolean) => Promise<TurnResult>;
  onActive?: (flowId: string | null, nodeId: string | null) => void;
  title?: string;
  compact?: boolean;
}) => {
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<RunState | null>(null);
  const [first, setFirst] = useState(true);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [showVars, setShowVars] = useState(false);
  const seq = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [lines, busy]);

  const send = async (text: string) => {
    if (busy) return;
    const t = text.trim();
    if (t) setLines((l) => [...l, { id: ++seq.current, from: 'user', text: t }]);
    setInput('');
    setBusy(true);
    try {
      const r = await run(t, state, first);
      setFirst(false);
      setState(r.state);
      const last = r.trace[r.trace.length - 1];
      onActive?.(r.state.awaiting ? r.state.flowId : last?.flowId ?? null, r.state.awaiting ? r.state.nodeId : last?.nodeId ?? null);
      for (const o of r.outputs) {
        if (o.delayMs) await new Promise((res) => setTimeout(res, Math.min(o.delayMs!, 1500)));
        setLines((l) => [...l, { id: ++seq.current, from: 'bot', text: o.text, out: o }]);
      }
      const note = OUTCOME_NOTE[r.outcome];
      if (note) setLines((l) => [...l, { id: ++seq.current, from: 'note', text: note }]);
      if (!r.outputs.length && t && r.outcome === 'idle') setLines((l) => [...l, { id: ++seq.current, from: 'note', text: 'The bot stays quiet: no conversation is active and nothing matched. Try one of its phrases or “help”.' }]);
      if (!r.outputs.length && !t) setLines((l) => [...l, { id: ++seq.current, from: 'note', text: 'No welcome flow — type something to try your phrases.' }]);
    } catch (e) {
      setLines((l) => [...l, { id: ++seq.current, from: 'note', text: errorMessage(e) }]);
    } finally {
      setBusy(false);
    }
  };

  const restart = () => { setLines([]); setState(null); setFirst(true); onActive?.(null, null); };
  const lastButtons = [...lines].reverse().find((l) => l.from !== 'user')?.out?.buttons;
  const vars = Object.entries(state?.vars ?? {});

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {!compact && <p className="text-[11px] text-muted">Uses your latest changes. Nothing is sent or charged.</p>}
        </div>
        <IconButton label="Restart conversation" onClick={restart}><RotateCcw className="h-4 w-4" /></IconButton>
      </div>
      <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto px-3 py-3" aria-live="polite">
        {lines.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-xs text-muted">
            <BotIcon className="h-8 w-8 opacity-50" aria-hidden />
            <p>Start like a new visitor would.</p>
            <Button size="sm" onClick={() => void send('')}>Start conversation</Button>
          </div>
        )}
        <AnimatePresence initial={false}>
          {lines.map((l) => (
            <motion.div key={l.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}
              className={l.from === 'note' ? 'text-center text-[11px] italic text-muted' : `flex items-end gap-1.5 ${l.from === 'user' ? 'justify-end' : ''}`}>
              {l.from === 'note' ? l.text : (<>
                {l.from === 'bot' && <BotIcon className="mb-1 h-4 w-4 shrink-0 text-muted" aria-hidden />}
                <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${l.from === 'user' ? 'rounded-br-md bg-primary text-white' : 'rounded-bl-md bg-surface-2 text-ink'}`}>
                  {l.out?.mediaUrl && (l.out.mediaType === 'file'
                    ? <a href={l.out.mediaUrl} target="_blank" rel="noreferrer" className="mb-1 block text-xs underline">📄 Attachment</a>
                    : <img src={l.out.mediaUrl} alt="" className="mb-1 max-h-40 rounded-lg" />)}
                  {l.text}
                </div>
                {l.from === 'user' && <UserRound className="mb-1 h-4 w-4 shrink-0 text-muted" aria-hidden />}
              </>)}
            </motion.div>
          ))}
        </AnimatePresence>
        {busy && <div className="flex gap-1 pl-6" aria-label="Bot is typing"><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:120ms]" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:240ms]" /></div>}
      </div>
      {lastButtons?.length ? (
        <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2">
          {lastButtons.map((b) => b.url
            ? <a key={b.id} href={b.url} target="_blank" rel="noreferrer" className="rounded-full border border-primary/40 px-3 py-1 text-xs text-primary hover:bg-primary/10">{b.label} ↗</a>
            : <button key={b.id} disabled={busy} onClick={() => void send(b.label)} className="rounded-full border border-primary/40 px-3 py-1 text-xs text-primary transition-colors hover:bg-primary/10 disabled:opacity-50">{b.label}</button>)}
        </div>
      ) : null}
      <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) void send(input); }} className="flex items-center gap-2 border-t border-line p-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Type a message…" aria-label="Message"
          className="min-w-0 flex-1 rounded-full border border-line bg-background/60 px-3 py-2 text-sm text-ink outline-none focus:border-primary" />
        <IconButton label="Send" type="submit" disabled={busy || !input.trim()}><Send className="h-4 w-4" /></IconButton>
      </form>
      {!compact && (
        <div className="border-t border-line">
          <button type="button" aria-expanded={showVars} onClick={() => setShowVars((v) => !v)} className="flex w-full items-center justify-between px-4 py-2 text-xs text-muted hover:text-ink">
            Saved answers ({vars.length})<ChevronDown className={`h-3.5 w-3.5 transition-transform ${showVars ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {showVars && (
            <dl className="max-h-32 overflow-y-auto px-4 pb-3 text-xs">
              {vars.length === 0 ? <p className="text-muted">Nothing saved yet.</p> : vars.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 py-0.5"><dt className="font-mono text-muted">{k}</dt><dd className="truncate text-ink">{v}</dd></div>
              ))}
            </dl>
          )}
        </div>
      )}
    </div>
  );
};

export default TestChat;
