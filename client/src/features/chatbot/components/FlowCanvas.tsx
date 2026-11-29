import { memo, useCallback, useEffect, useMemo, useState, createContext, useContext } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, MiniMap, Handle, Position, MarkerType, Panel, useReactFlow, useViewport,
  type Node, type Edge, type NodeProps, type Connection, type NodeChangeset, type EdgeChangeset,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Flag, Plus, Minus, Maximize2, LayoutGrid, Undo2, Redo2, Keyboard, MessageCircle, Sparkles } from 'lucide-react';
import { NODE_META, outletsOf, summaryOf, connect, makeNode, detachTarget } from '../nodes.js';
import type { BotDefinition, BotFlow, BotNode, NodeType } from '../types.js';

export { START_ID, DND_TYPE } from '../nodes.js';
import { START_ID, DND_TYPE } from '../nodes.js';

interface CardData extends Record<string, unknown> { node: BotNode; summary: string; active: boolean; hasError: boolean }
interface StartData extends Record<string, unknown> { phrases: string[]; welcome: boolean; connected: boolean }

type AddFn = (sourceId: string, handle: string, at: { x: number; y: number }, type: NodeType) => void;
/** Lets a card add a connected step behind one of its free outlets. */
const AddCtx = createContext<AddFn>(() => undefined);

const PlusButton = ({ onPick }: { onPick: (t: NodeType) => void }) => {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button type="button" aria-label="Add the next step here" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        className="nodrag flex h-4 w-4 items-center justify-center rounded-full border border-line bg-surface text-muted hover:border-primary hover:text-primary">
        <Plus className="h-3 w-3" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="nodrag nowheel absolute left-6 top-1/2 z-50 w-52 -translate-y-1/2 rounded-ui border border-line bg-surface p-1 shadow-xl" onMouseLeave={() => setOpen(false)}>
          {(Object.keys(NODE_META) as NodeType[]).filter((t) => !NODE_META[t].advanced).map((t) => {
            const M = NODE_META[t];
            return (
              <button key={t} role="menuitem" type="button" onClick={(e) => { e.stopPropagation(); setOpen(false); onPick(t); }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-ink hover:bg-ink/5">
                <span className={`flex h-5 w-5 items-center justify-center rounded ${M.tone}`}><M.icon className="h-3 w-3" aria-hidden /></span>{M.label}
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
};

const Card = memo(({ id, data, selected, positionAbsoluteX, positionAbsoluteY }: NodeProps<Node<CardData>>) => {
  const { node, summary, active, hasError } = data;
  const add = useContext(AddCtx);
  const meta = NODE_META[node.type];
  const outs = outletsOf(node);
  return (
    <div className={`w-72 rounded-xl border bg-surface text-left shadow-sm transition-[box-shadow,border-color] duration-150 hover:shadow-md
      ${selected ? 'border-primary ring-2 ring-primary/25' : hasError ? 'border-rose-400/80' : 'border-line'} ${active ? 'ring-4 ring-emerald-400/50' : ''}`}>
      <Handle type="target" position={Position.Left} className="!h-3 !w-3 !border-2 !border-surface !bg-muted" />
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <span className={`flex h-6 w-6 items-center justify-center rounded-md ${meta.tone}`}><meta.icon className="h-3.5 w-3.5" aria-hidden /></span>
        <span className="flex-1 truncate text-xs font-semibold text-ink">{meta.label}</span>
        {hasError && <span className="h-2 w-2 rounded-full bg-rose-500" aria-label="Has problems" />}
      </div>
      <p className="line-clamp-4 whitespace-pre-line px-3 py-2 text-[13px] leading-snug text-ink/80">{summary}</p>
      {outs.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-line px-3 py-2">
          {outs.map((o) => (
            <div key={o.handle} className="relative flex items-center justify-end gap-2 text-[11px] text-muted">
              <span className="truncate">{o.label}</span>
              {!o.target && <PlusButton onPick={(t) => add(id, o.handle, { x: positionAbsoluteX + 360, y: positionAbsoluteY }, t)} />}
              <Handle id={o.handle} type="source" position={Position.Right}
                className={`!relative !right-auto !top-auto !translate-x-0 !translate-y-0 !h-3 !w-3 !border-2 !border-surface ${o.target ? '!bg-primary' : '!bg-line'}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
Card.displayName = 'BotNodeCard';

const StartCard = memo(({ data, selected }: NodeProps<Node<StartData>>) => (
  <div className={`w-60 rounded-xl border-2 bg-surface px-3 py-2.5 shadow-sm ${selected ? 'border-primary ring-2 ring-primary/25' : 'border-primary/40'}`}>
    <div className="flex items-center gap-2 text-xs font-semibold text-primary"><Flag className="h-3.5 w-3.5" aria-hidden />Start</div>
    <div className="mt-1.5 space-y-1 text-[12px] text-ink/80">
      {data.welcome && <p className="flex items-center gap-1"><Sparkles className="h-3 w-3 text-primary" aria-hidden />First message from someone</p>}
      {data.phrases.length > 0
        ? <p className="flex items-start gap-1"><MessageCircle className="mt-0.5 h-3 w-3 shrink-0 text-primary" aria-hidden /><span className="line-clamp-2">Says “{data.phrases.slice(0, 3).join('”, “')}”{data.phrases.length > 3 ? ` +${data.phrases.length - 3}` : ''}</span></p>
        : !data.welcome && <p className="text-amber-600">Click to choose when this flow starts</p>}
    </div>
    <Handle id="start" type="source" position={Position.Right} className={`!h-3 !w-3 !border-2 !border-surface ${data.connected ? '!bg-primary' : '!bg-line'}`} />
  </div>
));
StartCard.displayName = 'BotStartCard';
const nodeTypes = { card: Card, start: StartCard };

/** Left-to-right layered layout from the start step (breadth-first); unconnected steps go in a final column. */
export const autoLayout = (flow: BotFlow): BotFlow => {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const depth = new Map<string, number>();
  const queue = flow.startNodeId && byId.has(flow.startNodeId) ? [flow.startNodeId] : [];
  if (queue[0]) depth.set(queue[0], 0);
  while (queue.length) {
    const id = queue.shift()!;
    for (const o of outletsOf(byId.get(id)!)) if (o.target && byId.has(o.target) && !depth.has(o.target)) { depth.set(o.target, depth.get(id)! + 1); queue.push(o.target); }
  }
  const maxDepth = Math.max(-1, ...depth.values());
  const layers: string[][] = [];
  for (const n of flow.nodes) { const d = depth.get(n.id) ?? maxDepth + 1; (layers[d] ??= []).push(n.id); }
  const pos = new Map<string, { x: number; y: number }>();
  layers.forEach((ids, d) => ids.forEach((id, i) => pos.set(id, { x: d * 380, y: Math.round((i - (ids.length - 1) / 2) * 240) })));
  return { ...flow, nodes: flow.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })) };
};

export interface FlowCanvasProps {
  flow: BotFlow; def: BotDefinition; selectedId: string | null; activeNodeId: string | null; errorNodeIds: Set<string>;
  onSelect: (id: string | null) => void; onChangeFlow: (fn: (f: BotFlow) => BotFlow) => void;
  onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; onShortcuts: () => void;
}

const Inner = ({ flow, def, selectedId, activeNodeId, errorNodeIds, onSelect, onChangeFlow, onUndo, onRedo, canUndo, canRedo, onShortcuts }: FlowCanvasProps) => {
  const rf = useReactFlow();
  const { zoom } = useViewport();
  const [multi, setMulti] = useState<Set<string>>(new Set());
  const phrases = useMemo(() => def.triggers.filter((t) => t.flowId === flow.id && t.enabled).flatMap((t) => t.values), [def.triggers, flow.id]);
  const startPos = useMemo(() => {
    const s = flow.nodes.find((n) => n.id === flow.startNodeId) ?? flow.nodes[0];
    return s ? { x: s.position.x - 340, y: s.position.y } : { x: 0, y: 0 };
  }, [flow]);

  useEffect(() => { const t = setTimeout(() => void rf.fitView({ padding: 0.2, maxZoom: 1, duration: 200 }), 40); return () => clearTimeout(t); }, [flow.id, rf]);
  useEffect(() => { if (selectedId && !multi.has(selectedId)) setMulti(new Set([selectedId])); if (!selectedId && multi.size === 1) setMulti(new Set()); }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const nodes = useMemo<Node[]>(() => [
    { id: START_ID, type: 'start', position: startPos, deletable: false, draggable: false, selected: multi.has(START_ID),
      data: { phrases, welcome: def.settings.welcomeFlowId === flow.id, connected: flow.nodes.some((n) => n.id === flow.startNodeId) } satisfies StartData },
    ...flow.nodes.map((n) => ({
      id: n.id, type: 'card', position: n.position, selected: multi.has(n.id),
      data: { node: n, summary: summaryOf(n, def), active: n.id === activeNodeId, hasError: errorNodeIds.has(n.id) } satisfies CardData,
    })),
  ], [flow, def, multi, activeNodeId, errorNodeIds, startPos, phrases]);

  const edges = useMemo<Edge[]>(() => {
    const out: Edge[] = [];
    if (flow.nodes.some((n) => n.id === flow.startNodeId))
      out.push({ id: `${START_ID}:start`, source: START_ID, sourceHandle: 'start', target: flow.startNodeId, type: 'smoothstep', deletable: false, markerEnd: { type: MarkerType.ArrowClosed }, style: { strokeWidth: 2 } });
    for (const n of flow.nodes) for (const o of outletsOf(n)) {
      if (!o.target || !flow.nodes.some((x) => x.id === o.target)) continue;
      const labelled = n.type === 'buttons' || n.type === 'condition' || o.handle !== 'next';
      out.push({
        id: `${n.id}:${o.handle}`, source: n.id, sourceHandle: o.handle, target: o.target, type: 'smoothstep', animated: n.id === activeNodeId,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 }, style: { strokeWidth: 1.5 },
        ...(labelled ? { label: o.label.length > 18 ? `${o.label.slice(0, 17)}…` : o.label, labelBgPadding: [6, 3] as [number, number], labelBgBorderRadius: 6, labelStyle: { fontSize: 11, fill: 'var(--color-muted)' }, labelBgStyle: { fill: 'var(--color-surface-2)' } } : {}),
      });
    }
    return out;
  }, [flow, activeNodeId]);

  const deleteNodes = useCallback((ids: string[]) => {
    const real = ids.filter((i) => i !== START_ID);
    if (!real.length) return;
    onChangeFlow((f) => {
      let next = f;
      for (const id of real) next = detachTarget(next, id);
      return { ...next, startNodeId: real.includes(f.startNodeId) ? next.nodes[0]?.id ?? '' : f.startNodeId };
    });
    setMulti(new Set());
    onSelect(null);
  }, [onChangeFlow, onSelect]);

  const onNodesChange = useCallback((changes: NodeChangeset<Node>) => {
    const moves = new Map<string, { x: number; y: number }>();
    const removes: string[] = [];
    let selection: Set<string> | null = null;
    for (const c of changes.toArray()) {
      if (c.type === 'position' && c.position && c.id !== START_ID) moves.set(c.id, { x: Math.round(c.position.x), y: Math.round(c.position.y) });
      if (c.type === 'remove') removes.push(c.id);
      if (c.type === 'select') { selection ??= new Set(multi); if (c.selected) selection.add(c.id); else selection.delete(c.id); }
    }
    if (moves.size) onChangeFlow((f) => ({ ...f, nodes: f.nodes.map((n) => (moves.has(n.id) ? { ...n, position: moves.get(n.id)! } : n)) }));
    if (removes.length) deleteNodes(removes);
    else if (selection) { setMulti(selection); onSelect(selection.size === 1 ? [...selection][0]! : null); }
  }, [onChangeFlow, deleteNodes, multi, onSelect]);

  const onEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    const removed = changes.toArray().filter((c) => c.type === 'remove');
    if (!removed.length) return;
    onChangeFlow((f) => ({ ...f, nodes: f.nodes.map((n) => removed.reduce((acc, c) => {
      const [src, handle] = c.id.split(/:(.+)/);
      return src === n.id && handle ? connect(acc, handle, undefined) : acc;
    }, n)) }));
  }, [onChangeFlow]);

  const onConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target || c.source === c.target || c.target === START_ID) return;
    if (c.source === START_ID) { onChangeFlow((f) => ({ ...f, startNodeId: c.target! })); return; }
    if (!c.sourceHandle) return;
    onChangeFlow((f) => ({ ...f, nodes: f.nodes.map((n) => (n.id === c.source ? connect(n, c.sourceHandle!, c.target) : n)) }));
  }, [onChangeFlow]);

  const addAfter = useCallback<AddFn>((sourceId, handle, at, type) => {
    const n = makeNode(type, { x: Math.round(at.x / 20) * 20, y: Math.round(at.y / 20) * 20 });
    onChangeFlow((f) => ({ ...f, nodes: [...f.nodes.map((x) => (x.id === sourceId ? connect(x, handle, n.id) : x)), n] }));
    onSelect(n.id);
  }, [onChangeFlow, onSelect]);

  const onDrop = useCallback((e: React.DragEvent) => {
    const type = e.dataTransfer.getData(DND_TYPE) as NodeType;
    if (!type || !NODE_META[type]) return;
    e.preventDefault();
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const n = makeNode(type, { x: Math.round((p.x - 144) / 20) * 20, y: Math.round((p.y - 40) / 20) * 20 });
    onChangeFlow((f) => ({ ...f, nodes: [...f.nodes, n], startNodeId: f.nodes.some((x) => x.id === f.startNodeId) ? f.startNodeId : n.id }));
    onSelect(n.id);
  }, [rf, onChangeFlow, onSelect]);

  const tool = 'flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-40';
  return (
    <AddCtx.Provider value={addAfter}>
      <div className="h-full w-full" onDrop={onDrop}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DND_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}>
        <ReactFlow
          nodes={nodes} edges={edges} nodeTypes={nodeTypes}
          onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
          onPaneClick={() => { setMulti(new Set()); onSelect(null); }}
          deleteKeyCode={['Delete', 'Backspace']} multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
          snapToGrid snapGrid={[20, 20]} fitView fitViewOptions={{ padding: 0.2, maxZoom: 1 }} minZoom={0.15} maxZoom={1.75}
          proOptions={{ hideAttribution: true }} className="bg-background"
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} className="opacity-70" />
          <MiniMap pannable zoomable position="bottom-right" className="!hidden !rounded-ui !border !border-line !bg-surface md:!block" maskColor="rgb(0 0 0 / 0.25)" bgColor="var(--color-surface)" nodeColor="var(--color-surface-2)" nodeStrokeColor="var(--color-line)" nodeBorderRadius={8} />
          <Panel position="bottom-left" className="flex items-center gap-0.5 rounded-ui border border-line bg-surface p-1 shadow-sm">
            <button className={tool} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" onClick={onUndo} disabled={!canUndo}><Undo2 className="h-4 w-4" /></button>
            <button className={tool} aria-label="Redo (Ctrl+Y)" title="Redo (Ctrl+Y)" onClick={onRedo} disabled={!canRedo}><Redo2 className="h-4 w-4" /></button>
            <span className="mx-1 h-5 w-px bg-line" />
            <button className={tool} aria-label="Zoom out" onClick={() => void rf.zoomOut({ duration: 150 })}><Minus className="h-4 w-4" /></button>
            <span className="w-11 text-center text-xs tabular-nums text-muted">{Math.round(zoom * 100)}%</span>
            <button className={tool} aria-label="Zoom in" onClick={() => void rf.zoomIn({ duration: 150 })}><Plus className="h-4 w-4" /></button>
            <button className={tool} aria-label="Fit to screen" title="Fit to screen" onClick={() => void rf.fitView({ padding: 0.2, maxZoom: 1, duration: 200 })}><Maximize2 className="h-4 w-4" /></button>
            <button className={tool} aria-label="Tidy up layout" title="Tidy up layout" onClick={() => { onChangeFlow(autoLayout); setTimeout(() => void rf.fitView({ padding: 0.2, maxZoom: 1, duration: 250 }), 60); }}><LayoutGrid className="h-4 w-4" /></button>
            <button className={tool} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={onShortcuts}><Keyboard className="h-4 w-4" /></button>
          </Panel>
          {flow.nodes.length === 0 && (
            <Panel position="top-center" className="!mt-24">
              <div className="rounded-xl border border-dashed border-primary/40 bg-surface/90 px-6 py-5 text-center shadow-sm backdrop-blur">
                <p className="text-sm font-semibold text-ink">Add your first step</p>
                <p className="mt-1 text-xs text-muted">Drag a step from the left onto the canvas, or click one to add it.</p>
              </div>
            </Panel>
          )}
        </ReactFlow>
      </div>
    </AddCtx.Provider>
  );
};

export const FlowCanvas = (p: FlowCanvasProps) => <ReactFlowProvider><Inner {...p} /></ReactFlowProvider>;
export default FlowCanvas;
