import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Armchair, Eraser, LayoutGrid, MoreHorizontal, Plus, Rows3, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useOwner } from './context/OwnerContext.js';
import { ContextBar } from './components/ContextBar.js';
import { SEO } from '../../../components/common/SEO.js';
import {
  Button, EmptyState, Field, Grid, IconButton, Input, Menu, Modal, Notice, PageHeader, Panel, QueryState, SegmentedControl, StatCard,
} from '../../../components/ui/index.js';
import { useLayoutEditor, type Brush, type EditorRow, type GenerateConfig, type PriceGroup } from '../../../hooks/useLayoutEditor.js';
import { PRICE_GROUPS } from '../../../constants/priceGroups.js';
import { getTierColor, TIER_LABELS } from '../components/booking/constants.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { cn } from '../../../utils/cn.js';

const tierKey = (pg: PriceGroup) => pg.toLowerCase();
const tierName = (pg: PriceGroup) => TIER_LABELS[tierKey(pg)] ?? pg;

/** One editable cell: seat (tinted by tier) or aisle. Paints on click and while dragging. */
const Cell = memo(({ col, onPaint, onDragPaint }: {
  col: EditorRow extends infer R ? R extends { type: 'row'; columns: (infer C)[] } ? C : never : never;
  onPaint: () => void;
  onDragPaint: () => void;
}) => {
  if (col.type === 'space') {
    return (
      <button
        type="button"
        onPointerDown={onPaint}
        onPointerEnter={onDragPaint}
        aria-label="Aisle"
        className="h-8 w-5 shrink-0 rounded border border-dashed border-transparent hover:border-line"
      />
    );
  }
  const c = getTierColor(tierKey(col.priceGroup));
  return (
    <button
      type="button"
      onPointerDown={onPaint}
      onPointerEnter={onDragPaint}
      aria-label={`Seat ${col.name}, ${tierName(col.priceGroup)}`}
      title={`Seat ${col.name} · ${tierName(col.priceGroup)}`}
      className={cn('flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-t-[7px] rounded-b-[4px] border text-[11px] tabular-nums transition-colors', c.ring, c.text, c.hover)}
    >
      {col.name}
    </button>
  );
});
Cell.displayName = 'Cell';

const BRUSHES: { value: Brush; label: string }[] = [
  ...PRICE_GROUPS.map((pg) => ({ value: pg as Brush, label: tierName(pg) })),
  { value: 'AISLE', label: 'Aisle' },
  { value: 'ERASE', label: 'Remove' },
];

/** Seat layout designer for a screen: paint tiers, aisles and walkways; generate a full house in one step. */
export const OwnerArchitecture = () => {
  const { screens, selectedScreenId, loading } = useOwner();
  const ed = useLayoutEditor();
  const [brush, setBrush] = useState<Brush>('STANDARD');
  const [baseline, setBaseline] = useState('[]');
  const [generating, setGenerating] = useState(false);
  const dragging = useRef(false);

  // Load the selected screen's layout.
  useEffect(() => {
    const screen = screens.find((s) => s._id === selectedScreenId);
    const layout = (screen?.layout ?? []) as EditorRow[];
    ed.setRows(layout);
    setBaseline(JSON.stringify(layout));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedScreenId, screens]);

  useEffect(() => {
    const stop = () => { dragging.current = false; };
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  const dirty = useMemo(() => JSON.stringify(ed.rows) !== baseline, [ed.rows, baseline]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!selectedScreenId) return;
    await ed.save(selectedScreenId);
  }, [ed, selectedScreenId]);

  // After a successful save the editor content becomes the new baseline, and
  // the cached screen keeps it so switching screens doesn't show stale seats.
  useEffect(() => {
    if (ed.saveStatus !== 'success') return;
    setBaseline(JSON.stringify(ed.rows));
    const screen = screens.find((s) => s._id === selectedScreenId);
    if (screen) screen.layout = ed.rows;
  }, [ed.saveStatus, ed.rows, screens, selectedScreenId]);

  const paint = (ri: number, ci: number) => { dragging.current = true; ed.paintCell(ri, ci, brush); };
  const dragPaint = (ri: number, ci: number) => { if (dragging.current && brush !== 'ERASE') ed.paintCell(ri, ci, brush); };

  const removeRow = async (index: number) => {
    const row = ed.rows[index];
    if (row?.type === 'row' && row.columns.some((c) => c.type === 'seat')) {
      if (!(await confirmDialog({ title: `Delete row ${row.name}?`, message: 'All seats in this row will be removed from the layout.', confirmText: 'Delete row' }))) return;
    }
    ed.removeRow(index);
  };

  if (loading) return <QueryState isLoading error={null}>{null}</QueryState>;

  return (
    <>
      <SEO title="Seat layout" description="Design seating, aisles and price tiers for each screen." />
      <PageHeader
        icon={<LayoutGrid className="h-5 w-5" />}
        title="Seat layout"
        description="Paint seats with a tier, add aisles and walkways, then save. Changes apply to future bookings."
        actions={selectedScreenId ? <Button variant="secondary" onClick={() => setGenerating(true)}><Wand2 className="h-4 w-4" aria-hidden />Generate layout</Button> : undefined}
      />

      <ContextBar onSaveLayout={() => void save()} saveStatus={ed.saveStatus} />

      {!selectedScreenId ? (
        <Panel><EmptyState icon={<LayoutGrid className="h-5 w-5" />} title="Choose a cinema and screen" description="Pick them above to edit that screen's seating." /></Panel>
      ) : (
        <div className="space-y-5">
          <Grid cols={4}>
            <StatCard label="Seats" value={ed.totalSeats} icon={<Armchair className="h-4 w-4" />} />
            <StatCard label="Rows" value={ed.rowCount} icon={<Rows3 className="h-4 w-4" />} />
            {PRICE_GROUPS.filter((pg) => ed.seatBreakdown[pg] > 0).slice(0, 2).map((pg) => (
              <StatCard key={pg} label={tierName(pg)} value={ed.seatBreakdown[pg]} hint={`${Math.round((ed.seatBreakdown[pg] / Math.max(1, ed.totalSeats)) * 100)}% of seats`} />
            ))}
          </Grid>

          {dirty && <Notice tone="warning" title="Unsaved changes" action={<Button size="sm" loading={ed.saveStatus === 'saving'} onClick={() => void save()}>Save layout</Button>}>Save to apply this layout to new bookings.</Notice>}

          <Panel padded={false}>
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-3 sm:p-4">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm text-muted">Brush</span>
                <SegmentedControl label="Brush" size="sm" value={brush} onChange={setBrush} options={BRUSHES.map((b) => ({
                  ...b,
                  icon: b.value === 'ERASE' ? <Eraser className="h-3.5 w-3.5" aria-hidden />
                    : b.value === 'AISLE' ? undefined
                    : <span className={cn('h-2 w-2 rounded-full', getTierColor(tierKey(b.value as PriceGroup)).dot)} aria-hidden />,
                }))} />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => ed.addRow('row')}><Plus className="h-4 w-4" aria-hidden />Row</Button>
                <Button size="sm" variant="secondary" onClick={() => ed.addRow('space')}><Plus className="h-4 w-4" aria-hidden />Walkway</Button>
              </div>
            </div>

            {/* Canvas */}
            {ed.rows.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="h-5 w-5" />}
                title="No seats yet"
                description="Generate a full layout in one step, or add rows one by one."
                action={<Button onClick={() => setGenerating(true)}><Wand2 className="h-4 w-4" aria-hidden />Generate layout</Button>}
              />
            ) : (
              <div className="custom-scrollbar overflow-auto px-4 pb-8 pt-6 touch-none" onPointerLeave={() => { dragging.current = false; }}>
                <div className="mx-auto inline-flex min-w-full flex-col items-center gap-2">
                  <div className="mb-6 flex w-full max-w-xl flex-col items-center">
                    <div className="h-1.5 w-full rounded-full bg-primary/60" aria-hidden />
                    <p className="mt-2 text-xs text-muted">Screen</p>
                  </div>

                  {ed.rows.map((row, ri) => row.type === 'space' ? (
                    <div key={`w-${ri}`} className="group flex w-full max-w-3xl items-center gap-2 py-1">
                      <span className="h-px flex-1 border-t border-dashed border-line" />
                      <span className="text-xs text-muted">Walkway</span>
                      <span className="h-px flex-1 border-t border-dashed border-line" />
                      <IconButton size="sm" label="Remove walkway" onClick={() => ed.removeRow(ri)}><Trash2 size={14} /></IconButton>
                    </div>
                  ) : (
                    <div key={`r-${ri}`} className="flex items-center gap-1.5">
                      <span className="w-7 text-center text-xs font-medium text-muted">{row.name}</span>
                      {row.columns.map((col, ci) => (
                        <Cell key={ci} col={col} onPaint={() => paint(ri, ci)} onDragPaint={() => dragPaint(ri, ci)} />
                      ))}
                      <IconButton size="sm" label={`Add seat to row ${row.name}`} onClick={() => ed.addColumn(ri, 'seat')}><Plus size={14} /></IconButton>
                      <Menu
                        label={`Row ${row.name} options`}
                        trigger={(p) => <IconButton size="sm" label={`Row ${row.name} options`} {...p}><MoreHorizontal size={15} /></IconButton>}
                        items={[
                          { label: 'Add 5 seats', icon: <Plus size={14} />, onSelect: () => ed.addColumn(ri, 'seat', 5) },
                          { label: 'Add aisle at end', onSelect: () => ed.addColumn(ri, 'space') },
                          ...PRICE_GROUPS.map((pg) => ({ label: `Make whole row ${tierName(pg)}`, icon: <span className={cn('h-2 w-2 rounded-full', getTierColor(tierKey(pg)).dot)} />, onSelect: () => ed.applyCategoryToRow(ri, pg) })),
                          { label: 'Move up', icon: <ArrowUp size={14} />, disabled: ri === 0, onSelect: () => ed.moveRow(ri, -1) },
                          { label: 'Move down', icon: <ArrowDown size={14} />, disabled: ri === ed.rows.length - 1, onSelect: () => ed.moveRow(ri, 1) },
                          { label: 'Delete row', icon: <Trash2 size={14} />, danger: true, onSelect: () => void removeRow(ri) },
                        ]}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line px-4 py-3 text-xs text-muted">
              {PRICE_GROUPS.map((pg) => (
                <span key={pg} className="flex items-center gap-1.5"><span className={cn('h-3 w-3 rounded-[3px] border', getTierColor(tierKey(pg)).ring)} />{tierName(pg)} · {ed.seatBreakdown[pg]}</span>
              ))}
              <span className="ml-auto hidden sm:inline">Tip: drag across seats to paint many at once.</span>
            </div>
          </Panel>
        </div>
      )}

      <GenerateModal
        open={generating}
        hasSeats={ed.totalSeats > 0}
        onClose={() => setGenerating(false)}
        onGenerate={(cfg) => { ed.generate(cfg); setGenerating(false); }}
      />
    </>
  );
};

/** Parse "4, 16" into [4, 16]. */
const numbers = (s: string) => s.split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);

const GenerateModal = ({ open, hasSeats, onClose, onGenerate }: {
  open: boolean; hasSeats: boolean; onClose: () => void; onGenerate: (cfg: GenerateConfig) => void;
}) => {
  const [rows, setRows] = useState('12');
  const [seats, setSeats] = useState('20');
  const [aisles, setAisles] = useState('4, 16');
  const [walkway, setWalkway] = useState('6');
  const [premium, setPremium] = useState('4');
  const [recliner, setRecliner] = useState('2');

  const r = Math.min(40, Math.max(1, Number(rows) || 0));
  const s = Math.min(60, Math.max(1, Number(seats) || 0));
  const rec = Math.min(r, Math.max(0, Number(recliner) || 0));
  const prem = Math.min(r - rec, Math.max(0, Number(premium) || 0));
  const std = r - rec - prem;
  const total = r * s;

  const submit = async () => {
    if (hasSeats && !(await confirmDialog({ title: 'Replace the current layout?', message: 'The generated layout replaces every row on this screen. Nothing is saved until you click Save.', confirmText: 'Replace', tone: 'warning' }))) return;
    onGenerate({
      rows: r,
      seatsPerRow: s,
      aisleAfter: numbers(aisles),
      walkwayAfter: numbers(walkway),
      tiers: [
        { fromRow: 0, toRow: std - 1, tier: 'STANDARD' },
        { fromRow: std, toRow: std + prem - 1, tier: 'PREMIUM' },
        { fromRow: std + prem, toRow: r - 1, tier: 'RECLINER' },
      ],
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generate a layout"
      description="Build a full auditorium in one step, then fine-tune it with the brush."
      size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => void submit()}>Generate {total} seats</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Rows" hint="Up to 40"><Input type="number" min={1} max={40} value={rows} onChange={(e) => setRows(e.target.value)} /></Field>
        <Field label="Seats per row" hint="Up to 60"><Input type="number" min={1} max={60} value={seats} onChange={(e) => setSeats(e.target.value)} /></Field>
        <Field label="Aisles after seat numbers" hint="e.g. 4, 16"><Input value={aisles} onChange={(e) => setAisles(e.target.value)} /></Field>
        <Field label="Walkway before row number" hint="e.g. 6 = between rows F and G"><Input value={walkway} onChange={(e) => setWalkway(e.target.value)} /></Field>
        <Field label="Premium rows" hint="Counted from the back, before recliners"><Input type="number" min={0} value={premium} onChange={(e) => setPremium(e.target.value)} /></Field>
        <Field label="Recliner rows" hint="Back rows"><Input type="number" min={0} value={recliner} onChange={(e) => setRecliner(e.target.value)} /></Field>
      </div>
      <p className="mt-4 text-sm text-muted">
        {std} standard, {prem} premium and {rec} recliner {r === 1 ? 'row' : 'rows'} · {total} seats in total.
      </p>
    </Modal>
  );
};
