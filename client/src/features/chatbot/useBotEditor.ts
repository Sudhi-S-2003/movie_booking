import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { chatbotApi, errorMessage } from './api.js';
import type { Bot, BotDefinition, BotFlow, BotNode, Issue } from './types.js';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

/**
 * Draft editing with debounced autosave (optimistic concurrency via
 * `draftRevision`). `flush()` resolves once the server has the latest draft
 * (used before test runs and publishing).
 */
export const useBotEditor = (botId: string) => {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['chatbot', botId], queryFn: () => chatbotApi.get(botId), refetchOnWindowFocus: false });
  const [bot, setBot] = useState<Bot | null>(null);
  const [def, setDef] = useState<BotDefinition | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [save, setSave] = useState<SaveState>('saved');
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const latest = useRef<BotDefinition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    if (!query.data || def) return;
    setBot(query.data.bot);
    setDef(query.data.draft);
    latest.current = query.data.draft;
    setIssues(query.data.issues);
    revision.current = query.data.bot.draftRevision;
  }, [query.data, def]);

  const persist = useCallback(async () => {
    if (inflight.current) await inflight.current;
    if (!dirty.current || !latest.current) return;
    dirty.current = false;
    setSave('saving');
    const p = chatbotApi
      .saveDraft(botId, latest.current, revision.current)
      .then((r) => {
        revision.current = r.revision;
        setIssues(r.issues);
        setError(null);
        setSave(dirty.current ? 'dirty' : 'saved');
      })
      .catch((e: unknown) => {
        const status = (e as { status?: number }).status;
        setSave(status === 409 ? 'conflict' : 'error');
        setError(errorMessage(e));
        dirty.current = true;
      })
      .finally(() => { inflight.current = null; });
    inflight.current = p;
    await p;
  }, [botId]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await persist();
  }, [persist]);

  // Undo / redo: snapshots of the draft; rapid edits (dragging, typing) coalesce into one step.
  const past = useRef<BotDefinition[]>([]);
  const future = useRef<BotDefinition[]>([]);
  const lastPush = useRef(0);
  const [historyTick, setHistoryTick] = useState(0);

  const schedule = useCallback(() => {
    dirty.current = true;
    setSave("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 700);
  }, [persist]);

  const update = useCallback((fn: (d: BotDefinition) => BotDefinition) => {
    const prev = latest.current;
    if (!prev) return;
    const next = fn(prev);
    if (next === prev) return;
    const now = Date.now();
    if (now - lastPush.current > 600) { past.current = [...past.current.slice(-49), prev]; future.current = []; setHistoryTick((t) => t + 1); }
    lastPush.current = now;
    latest.current = next;
    setDef(next);
    schedule();
  }, [schedule]);

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev || !latest.current) return;
    future.current.push(latest.current);
    latest.current = prev; setDef(prev); lastPush.current = 0; setHistoryTick((t) => t + 1); schedule();
  }, [schedule]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next || !latest.current) return;
    past.current.push(latest.current);
    latest.current = next; setDef(next); lastPush.current = 0; setHistoryTick((t) => t + 1); schedule();
  }, [schedule]);

  // Save on tab close / route change.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current) { void persist(); e.preventDefault(); } };
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('beforeunload', onUnload); if (dirty.current) void persist(); };
  }, [persist]);

  const updateFlow = useCallback((flowId: string, fn: (f: BotFlow) => BotFlow) =>
    update((d) => ({ ...d, flows: d.flows.map((f) => (f.id === flowId ? fn(f) : f)) })), [update]);
  const updateNode = useCallback((flowId: string, node: BotNode) =>
    updateFlow(flowId, (f) => ({ ...f, nodes: f.nodes.map((n) => (n.id === node.id ? node : n)) })), [updateFlow]);

  const replaceDraft = useCallback((d: BotDefinition, rev: number) => {
    latest.current = d;
    revision.current = rev;
    dirty.current = false;
    setDef(d);
    setSave('saved');
  }, []);

  const reload = useCallback(async () => {
    const r = await chatbotApi.get(botId);
    setBot(r.bot);
    replaceDraft(r.draft, r.bot.draftRevision);
    setIssues(r.issues);
    setError(null);
    void qc.invalidateQueries({ queryKey: ['chatbots'] });
  }, [botId, qc, replaceDraft]);

  return { query, bot, setBot, def, issues, setIssues, save, error, update, undo, redo, canUndo: historyTick >= 0 && past.current.length > 0, canRedo: historyTick >= 0 && future.current.length > 0, updateFlow, updateNode, flush, reload, replaceDraft, revision };
};
export type BotEditor = ReturnType<typeof useBotEditor>;
