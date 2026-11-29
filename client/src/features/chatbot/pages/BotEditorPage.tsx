import { useCallback, useEffect, useMemo, useState, lazy, Suspense, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, CloudOff, Loader2, Plus, History, MessageCircle, AlertTriangle, CheckCircle2, Rocket, Flag, X, MoreHorizontal, FileUp, Undo2, Redo2 } from 'lucide-react';
import { Button, IconButton, Badge, Spinner, Notice, Menu, Switch, QueryState, Modal } from '../../../components/ui/index.js';
import { toast } from '../../../utils/toast.js';
import { chatbotApi, errorMessage } from '../api.js';
import { useBotEditor } from '../useBotEditor.js';
import { NODE_META, makeNode, outletsOf, connect, detachTarget, summaryOf, START_ID } from '../nodes.js';
import { FlowSidebar, StartInspector } from '../components/FlowSidebar.js';
import { NodeInspector } from '../components/NodeInspector.js';
import { TestChat } from '../components/TestChat.js';
import { SettingsPanel } from '../components/SettingsPanel.js';
import { InsightsPanel } from '../components/InsightsPanel.js';
import { FaqImport } from '../components/FaqImport.js';
import { VersionsDrawer } from '../components/VersionsDrawer.js';
import type { BotFlow, BotNode, FaqEntry, Issue, NodeType } from '../types.js';

const FlowCanvas = lazy(() => import('../components/FlowCanvas.js'));

type Section = 'build' | 'settings' | 'insights';
const STATUS: Record<string, { value: string; label: string }> = {
  draft: { value: 'draft', label: 'Not published' }, live: { value: 'active', label: 'Live' }, paused: { value: 'suspended', label: 'Paused' },
};
const SHORTCUTS: [string, string][] = [
  ['Ctrl/⌘ + Z', 'Undo'], ['Ctrl/⌘ + Y  or  Ctrl/⌘ + Shift + Z', 'Redo'], ['Delete / Backspace', 'Delete selected steps or connection'],
  ['Shift + click', 'Select several steps'], ['Esc', 'Close the side panel'], ['T', 'Show or hide the test chat'], ['?', 'Show this list'],
];

const useMedia = (q: string) => {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const on = () => setM(mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); }, [q]);
  return m;
};
const stored = (k: string, d: boolean) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch { return d; } };
const store = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* private mode */ } };
const isTyping = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)); };

/** Steps in reading order (from the start, following connections), then any unconnected ones. */
const orderedNodes = (flow: BotFlow): BotNode[] => {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const out: BotNode[] = [];
  const queue = [flow.startNodeId];
  while (queue.length) {
    const id = queue.shift()!;
    const n = byId.get(id);
    if (!n || seen.has(id)) continue;
    seen.add(id); out.push(n);
    for (const o of outletsOf(n)) if (o.target) queue.push(o.target);
  }
  return [...out, ...flow.nodes.filter((n) => !seen.has(n.id))];
};

/** Mobile bottom sheet. */
const Sheet = ({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) => (
  <AnimatePresence>
    {open && (<>
      <motion.div className="fixed inset-0 z-[60] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-x-0 bottom-0 z-[61] flex h-[85dvh] flex-col overflow-hidden rounded-t-2xl border-t border-line bg-surface shadow-2xl"
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}>
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden />
        <div className="min-h-0 flex-1">{children}</div>
      </motion.div>
    </>)}
  </AnimatePresence>
);

export const BotEditorPage = () => {
  const { id = '' } = useParams<{ id: string }>();
  const ed = useBotEditor(id);
  const qc = useQueryClient();
  const canvasMode = useMedia('(min-width: 1024px)');
  const wide = useMedia('(min-width: 1440px)');
  const [section, setSection] = useState<Section>('build');
  const [flowId, setFlowId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [active, setActive] = useState<{ flowId: string | null; nodeId: string | null }>({ flowId: null, nodeId: null });
  const [showIssues, setShowIssues] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(() => stored('bot.testOpen', true));
  const [collapsed, setCollapsed] = useState(() => stored('bot.sidebarCollapsed', false));
  const [shortcuts, setShortcuts] = useState(false);
  const [faq, setFaq] = useState<{ initial?: FaqEntry[] } | null>(null);
  const { def, bot, issues } = ed;

  useEffect(() => { store('bot.testOpen', testOpen); }, [testOpen]);
  useEffect(() => { store('bot.sidebarCollapsed', collapsed); }, [collapsed]);
  useEffect(() => { if (def && (!flowId || !def.flows.some((f) => f.id === flowId))) setFlowId(def.settings.welcomeFlowId ?? def.flows[0]?.id ?? null); }, [def, flowId]);

  const flow = def?.flows.find((f) => f.id === flowId) ?? null;
  const node = flow?.nodes.find((n) => n.id === selected) ?? null;
  const startSelected = selected === START_ID && !!flow;
  const errors = issues.filter((i) => i.level === 'error');
  const errorNodeIds = useMemo(() => new Set(errors.filter((i) => i.flowId === flowId && i.nodeId).map((i) => i.nodeId!)), [errors, flowId]);
  const changeFlow = useCallback((fn: (f: BotFlow) => BotFlow) => { if (flowId) ed.updateFlow(flowId, fn); }, [ed, flowId]);

  // Keyboard shortcuts.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (section !== 'build') return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') { setSelected(null); setShortcuts(false); return; }
      if (isTyping(e)) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); ed.redo(); }
      else if (e.key === '?') setShortcuts(true);
      else if (!mod && e.key.toLowerCase() === 't') setTestOpen((o) => !o);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [ed, section]);

  const addStep = (type: NodeType) => {
    if (!flow) return;
    const anchor = (node ?? [...flow.nodes].sort((a, b) => b.position.x - a.position.x)[0]) as BotNode | undefined;
    const n = makeNode(type, anchor ? { x: anchor.position.x + 380, y: anchor.position.y } : { x: 0, y: 0 });
    changeFlow((f) => {
      let nodes = [...f.nodes, n];
      const free = anchor ? outletsOf(anchor).find((o) => !o.target) : undefined;
      if (anchor && free) nodes = nodes.map((x) => (x.id === anchor.id ? connect(x, free.handle, n.id) : x));
      return { ...f, nodes, startNodeId: f.nodes.some((x) => x.id === f.startNodeId) ? f.startNodeId : n.id };
    });
    setSelected(n.id);
  };
  const deleteStep = (nodeId: string) => {
    changeFlow((f) => { const next = detachTarget(f, nodeId); return { ...next, startNodeId: f.startNodeId === nodeId ? next.nodes[0]?.id ?? '' : f.startNodeId }; });
    setSelected(null);
  };

  const publish = async () => {
    if (!bot) return;
    setPublishing(true);
    try {
      await ed.flush();
      const r = await chatbotApi.publish(bot.id);
      ed.setBot(r.bot);
      setShowIssues(false);
      void qc.invalidateQueries({ queryKey: ['chatbots'] });
      toast.success(r.version === 1 ? 'Your bot is live 🎉' : `Version ${r.version} is live`);
    } catch (e) {
      if ((e as { status?: number }).status === 422) {
        ed.setIssues(await chatbotApi.validate(bot.id).catch(() => issues));
        setShowIssues(true);
        toast.error('Fix the highlighted problems, then publish again');
      } else toast.error(errorMessage(e));
    } finally { setPublishing(false); }
  };
  const toggleLive = async (on: boolean) => {
    if (!bot) return;
    try { ed.setBot(on ? await chatbotApi.resume(bot.id) : await chatbotApi.pause(bot.id)); void qc.invalidateQueries({ queryKey: ['chatbots'] }); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  const goToIssue = (i: Issue) => {
    setSection('build');
    if (i.flowId) setFlowId(i.flowId);
    const t = i.triggerId ? def?.triggers.find((x) => x.id === i.triggerId) : undefined;
    if (t) { setFlowId(t.flowId); setSelected(START_ID); } else setSelected(i.nodeId ?? null);
    setShowIssues(false);
  };
  const runTest = useCallback(async (input: string, state: Parameters<typeof chatbotApi.test>[1]['state'], firstContact: boolean) => {
    await ed.flush();
    return chatbotApi.test(id, { input, state, firstContact });
  }, [ed, id]);
  const onActive = useCallback((f: string | null, n: string | null) => { setActive({ flowId: f, nodeId: n }); if (f) setFlowId(f); }, []);

  if (ed.query.isLoading || !def || !bot) {
    return <div className="fixed inset-0 z-40 flex items-center justify-center bg-background"><QueryState isLoading={ed.query.isLoading} error={ed.query.error} onRetry={() => void ed.query.refetch()}><Spinner /></QueryState></div>;
  }

  const saveIndicator = {
    saved: <span className="flex items-center gap-1"><Check className="h-3.5 w-3.5" aria-hidden />Saved</span>,
    dirty: <span>Editing…</span>,
    saving: <span className="flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Saving</span>,
    error: <span className="flex items-center gap-1 text-rose-500"><CloudOff className="h-3.5 w-3.5" aria-hidden />Not saved</span>,
    conflict: <span className="flex items-center gap-1 text-rose-500"><CloudOff className="h-3.5 w-3.5" aria-hidden />Changed elsewhere</span>,
  }[ed.save];

  const sidePanel = startSelected
    ? <StartInspector def={def} flow={flow!} issues={issues} update={ed.update} onClose={() => setSelected(null)} />
    : node && flow
      ? <NodeInspector node={node} flow={flow} def={def} issues={issues} onChange={(n) => ed.updateNode(flow.id, n)} onDelete={() => deleteStep(node.id)}
          onMakeStart={() => changeFlow((f) => ({ ...f, startNodeId: node.id }))} onClose={() => setSelected(null)} />
      : null;
  const testChat = <TestChat run={runTest} onActive={onActive} />;
  const sectionTabs = (
    <div role="tablist" aria-label="Editor sections" className="flex rounded-ui bg-ink/[0.04] p-0.5">
      {(['build', 'settings', 'insights'] as Section[]).map((s) => (
        <button key={s} role="tab" aria-selected={section === s} onClick={() => setSection(s)}
          className={`rounded-[calc(var(--radius-ui,0.5rem)-2px)] px-3 py-1 text-xs font-medium capitalize transition-colors ${section === s ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{s}</button>
      ))}
    </div>
  );

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      {/* Slim top bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 md:px-3">
        <Link to=".." relative="path" aria-label="Back to bots" className="rounded-ui p-1.5 text-muted hover:bg-ink/5 hover:text-ink"><ArrowLeft className="h-4 w-4" /></Link>
        <h1 className="max-w-[28vw] truncate text-sm font-semibold text-ink md:max-w-xs">{bot.name}</h1>
        <span className="hidden sm:inline"><Badge value={STATUS[bot.status]!.value} label={STATUS[bot.status]!.label} /></span>
        <span className="hidden text-xs text-muted lg:inline" aria-live="polite">{saveIndicator}</span>
        {ed.save === 'conflict' && <Button size="sm" variant="ghost" onClick={() => void ed.reload()}>Reload</Button>}
        <div className="mx-auto hidden md:block">{sectionTabs}</div>
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <button type="button" onClick={() => setShowIssues((s) => !s)} aria-expanded={showIssues}
            className={`flex items-center gap-1 rounded-ui px-2 py-1 text-xs ${errors.length ? 'text-rose-500 hover:bg-rose-500/10' : 'text-emerald-600 hover:bg-emerald-500/10'}`}>
            {errors.length ? <><AlertTriangle className="h-3.5 w-3.5" aria-hidden />{errors.length}<span className="hidden sm:inline">&nbsp;to fix</span></> : <><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /><span className="hidden sm:inline">Ready</span></>}
          </button>
          {bot.liveVersion && <div className="hidden lg:block"><Switch checked={bot.status === 'live'} onChange={(v) => void toggleLive(v)} label={bot.status === 'live' ? 'On' : 'Off'} /></div>}
          {section === 'build' && (
            <Button size="sm" variant={testOpen ? 'secondary' : 'ghost'} onClick={() => setTestOpen((o) => !o)} aria-pressed={testOpen}>
              <MessageCircle className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Test</span>
            </Button>
          )}
          <Menu label="More" trigger={(p) => <IconButton label="More actions" {...p}><MoreHorizontal className="h-4 w-4" /></IconButton>}
            items={[
              { label: 'Version history', icon: <History className="h-4 w-4" />, onSelect: () => setVersionsOpen(true) },
              { label: 'Build from FAQ', icon: <FileUp className="h-4 w-4" />, onSelect: () => setFaq({}) },
              { label: 'Undo', icon: <Undo2 className="h-4 w-4" />, onSelect: ed.undo, disabled: !ed.canUndo },
              { label: 'Redo', icon: <Redo2 className="h-4 w-4" />, onSelect: ed.redo, disabled: !ed.canRedo },
              ...(bot.liveVersion ? [{ label: bot.status === 'live' ? 'Pause bot' : 'Turn bot on', onSelect: () => void toggleLive(bot.status !== 'live') }] : []),
            ]} />
          <Button size="sm" loading={publishing} onClick={() => void publish()}><Rocket className="h-4 w-4" aria-hidden />Publish</Button>
        </div>
      </header>
      <div className="border-b border-line bg-surface px-2 py-1.5 md:hidden">{sectionTabs}</div>

      <AnimatePresence>
        {showIssues && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="shrink-0 overflow-hidden border-b border-line bg-surface">
            <div className="max-h-56 space-y-1 overflow-y-auto px-4 py-3">
              {issues.length === 0 ? <p className="text-sm text-emerald-600">Everything looks good. Publish to go live.</p> : issues.map((i, k) => (
                <button key={k} onClick={() => goToIssue(i)} className="flex w-full items-start gap-2 rounded-ui px-2 py-1 text-left text-sm hover:bg-ink/5">
                  <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${i.level === 'error' ? 'text-rose-500' : 'text-amber-500'}`} aria-hidden />
                  <span className="flex-1 text-ink">{i.message}</span>
                  {i.flowId && <span className="text-xs text-muted">{def.flows.find((f) => f.id === i.flowId)?.name}</span>}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative flex min-h-0 flex-1">
        {section === 'build' && (canvasMode ? (<>
          <aside className={`shrink-0 border-r border-line bg-surface transition-[width] duration-200 ${collapsed ? 'w-12' : 'w-64'}`} aria-label="Flows and steps">
            <FlowSidebar def={def} flowId={flowId} issues={issues} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)}
              onSelectFlow={(f) => { setFlowId(f); setSelected(null); }} update={ed.update} onImportFaq={() => setFaq({})} onAddStep={addStep} />
          </aside>
          <main className="relative min-w-0 flex-1">
            {flow ? (
              <Suspense fallback={<div className="flex h-full items-center justify-center"><Spinner /></div>}>
                <FlowCanvas flow={flow} def={def} selectedId={selected} activeNodeId={active.flowId === flow.id ? active.nodeId : null}
                  errorNodeIds={errorNodeIds} onSelect={setSelected} onChangeFlow={changeFlow}
                  onUndo={ed.undo} onRedo={ed.redo} canUndo={ed.canUndo} canRedo={ed.canRedo} onShortcuts={() => setShortcuts(true)} />
              </Suspense>
            ) : <div className="flex h-full items-center justify-center p-6"><Notice tone="info">Create a flow with + on the left to start building.</Notice></div>}
            {/* Test chat floats over the canvas on narrower screens. */}
            <AnimatePresence>
              {testOpen && !wide && (
                <motion.aside key="test-float" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.15 }}
                  className={`absolute bottom-3 top-3 z-20 w-[360px] overflow-hidden rounded-xl border border-line shadow-2xl ${sidePanel ? 'right-[372px]' : 'right-3'}`} aria-label="Test chat">
                  {testChat}
                </motion.aside>
              )}
            </AnimatePresence>
          </main>
          <AnimatePresence initial={false}>
            {sidePanel && (
              <motion.aside key="inspector" initial={{ width: 0, opacity: 0 }} animate={{ width: 360, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.18 }}
                className="shrink-0 overflow-hidden border-l border-line bg-surface" aria-label="Step settings">
                <div className="h-full w-[360px]">{sidePanel}</div>
              </motion.aside>
            )}
          </AnimatePresence>
          {testOpen && wide && <aside className="w-[360px] shrink-0 border-l border-line" aria-label="Test chat">{testChat}</aside>}
        </>) : (
          <main className="flex-1 overflow-y-auto pb-24">
            <div className="sticky top-0 z-10 flex items-center gap-2 overflow-x-auto border-b border-line bg-background/95 px-3 py-2 backdrop-blur no-scrollbar">
              {def.flows.map((f) => (
                <button key={f.id} onClick={() => { setFlowId(f.id); setSelected(null); }}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs ${f.id === flowId ? 'border-primary bg-primary/10 text-primary' : 'border-line text-muted'}`}>{f.name}</button>
              ))}
            </div>
            {flow ? (
              <ol className="space-y-2 p-3">
                <li>
                  <button onClick={() => setSelected(START_ID)} className="w-full rounded-ui border-2 border-primary/40 bg-surface p-3 text-left">
                    <div className="flex items-center gap-2 text-xs font-semibold text-primary"><Flag className="h-3.5 w-3.5" aria-hidden />Start</div>
                    <p className="mt-1 text-xs text-muted">{[def.settings.welcomeFlowId === flow.id && 'First message', ...def.triggers.filter((t) => t.flowId === flow.id).flatMap((t) => t.values).slice(0, 4).map((v) => `“${v}”`)].filter(Boolean).join(' · ') || 'Tap to choose when this flow starts'}</p>
                  </button>
                </li>
                {orderedNodes(flow).map((n, i) => {
                  const meta = NODE_META[n.type];
                  return (
                    <motion.li key={n.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.02 }}>
                      <button onClick={() => setSelected(n.id)} className={`w-full rounded-ui border bg-surface p-3 text-left ${errorNodeIds.has(n.id) ? 'border-rose-400/70' : 'border-line'} ${active.nodeId === n.id ? 'ring-2 ring-emerald-400/60' : ''}`}>
                        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                          <span className={`flex h-6 w-6 items-center justify-center rounded-md ${meta.tone}`}><meta.icon className="h-3.5 w-3.5" aria-hidden /></span>{meta.label}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-muted">{summaryOf(n, def)}</p>
                        {outletsOf(n).length > 0 && <p className="mt-1 text-[11px] text-muted">{outletsOf(n).map((o) => `${o.label} → ${o.target ? NODE_META[flow.nodes.find((x) => x.id === o.target)?.type ?? 'end'].label : 'ends'}`).join(' · ')}</p>}
                      </button>
                    </motion.li>
                  );
                })}
                <li>
                  <Menu label="Add a step" align="start" trigger={(p) => <Button size="sm" variant="secondary" block {...p}><Plus className="h-4 w-4" aria-hidden />Add step</Button>}
                    items={(Object.keys(NODE_META) as NodeType[]).map((t) => ({ label: NODE_META[t].label, onSelect: () => addStep(t) }))} />
                  <p className="mt-2 text-[11px] text-muted">New steps connect after the last selected step. Open on a larger screen to rearrange connections.</p>
                </li>
              </ol>
            ) : <div className="p-6"><Notice tone="info">No flows yet.</Notice></div>}
            <button onClick={() => setTestOpen(true)} className="fixed bottom-4 right-4 z-30 flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-medium text-white shadow-lg">
              <MessageCircle className="h-4 w-4" aria-hidden />Test
            </button>
            <Sheet open={!!sidePanel} onClose={() => setSelected(null)} label="Edit step">{sidePanel}</Sheet>
            <Sheet open={testOpen && !sidePanel} onClose={() => setTestOpen(false)} label="Test your bot">
              <div className="flex h-full flex-col"><div className="flex justify-end px-2"><IconButton label="Close test chat" onClick={() => setTestOpen(false)}><X className="h-4 w-4" /></IconButton></div><div className="min-h-0 flex-1">{testChat}</div></div>
            </Sheet>
          </main>
        ))}
        {section === 'settings' && <main className="flex-1 overflow-y-auto"><SettingsPanel bot={bot} def={def} update={ed.update} onBotChange={ed.setBot} /></main>}
        {section === 'insights' && (
          <main className="flex-1 overflow-y-auto">
            <InsightsPanel botId={bot.id} def={def}
              onCreateAnswer={(text) => setFaq({ initial: [{ question: text, answer: '', keywords: [] }] })}
              onOpenNode={(f, n) => { setSection('build'); setFlowId(f); setSelected(n); }} />
          </main>
        )}
      </div>

      {faq && <FaqImport botId={bot.id} open onClose={() => setFaq(null)} initial={faq.initial} flush={ed.flush} revision={() => ed.revision.current}
        onApplied={(r) => { ed.replaceDraft(r.draft, r.revision); ed.setIssues(r.issues); const last = r.draft.flows[r.draft.flows.length - 1]; if (last) { setSection('build'); setFlowId(last.id); } }} />}
      <VersionsDrawer bot={bot} open={versionsOpen} onClose={() => setVersionsOpen(false)}
        onRolledBack={(r) => { ed.setBot(r.bot); ed.replaceDraft(r.draft, r.bot.draftRevision); void qc.invalidateQueries({ queryKey: ['chatbots'] }); }} />
      <Modal open={shortcuts} onClose={() => setShortcuts(false)} title="Keyboard shortcuts" size="sm">
        <dl className="space-y-2 text-sm">{SHORTCUTS.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{v}</dt><dd><kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-xs">{k}</kbd></dd></div>)}</dl>
      </Modal>
    </div>
  );
};

export default BotEditorPage;
