import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer, Ticket, Undo2 } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import {
  Badge, Button, Dropdown, EmptyState, Field, Input, PageHeader, Panel, QueryState, SegmentedControl, StatCard, Grid,
} from '../../../components/ui/index.js';
import { useOwner } from './context/OwnerContext.js';
import { ContextBar } from './components/ContextBar.js';
import { adminApi, type CounterPaymentMethod, type CounterSale } from '../../../services/api/admin.api.js';
import { bookingsApi } from '../../../services/api/index.js';
import { bookingSocket } from '../../../services/socket/index.js';
import { useSeatTracking } from '../../../hooks/useSeatTracking.js';
import { SeatStatus } from '../../../constants/enums.js';
import { toast } from '../../../utils/toast.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { errorMessage } from '../../platform/format.js';
import { SeatMap } from '../components/booking/SeatMap.js';
import { SeatLegend } from '../components/booking/SeatLegend.js';
import { formatINR } from '../components/booking/constants.js';
import { seatTiers, tierPrices, tierSections, type LayoutRow, type PricingOverride } from '../components/booking/seatEngine.js';

const PAYMENT_OPTIONS: { value: CounterPaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
];

const showLabel = (s: { startTime: string; movieId?: unknown; format?: string }) => {
  const d = new Date(s.startTime);
  const movie = typeof s.movieId === 'object' && s.movieId ? (s.movieId as { title?: string }).title : undefined;
  return `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${movie ? ` · ${movie}` : ''}${s.format ? ` (${s.format})` : ''}`;
};

/** Print a simple paper receipt for a counter sale. */
const printReceipt = (sale: { transactionId: string; seatIds: string[]; total: number }, show: string, payment: string, customer?: string) => {
  const w = window.open('', '_blank', 'width=360,height=520');
  if (!w) { toast.error('Allow pop-ups to print receipts.'); return; }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  w.document.write(`<!doctype html><title>Receipt</title><body style="font:14px system-ui;padding:16px">
    <h2 style="margin:0 0 8px">Ticket receipt</h2><p>${esc(show)}</p>
    <p><b>Seats:</b> ${esc(sale.seatIds.join(', '))}</p><p><b>Total:</b> ${esc(formatINR(sale.total))} · ${esc(payment)}</p>
    ${customer ? `<p><b>Customer:</b> ${esc(customer)}</p>` : ''}<p style="color:#666;font-size:12px">Ref ${esc(sale.transactionId)}</p>
    <script>window.onload=()=>{window.print();}</script></body>`);
  w.document.close();
};

/**
 * Box office: sell tickets at the theatre counter. Seats sold here are marked
 * as sold for everyone immediately, so online customers can't book them.
 * Counter sales carry no platform fee and are visible only to the theatre.
 */
export const OwnerBoxOffice = () => {
  const { selectedScreenId } = useOwner();
  const qc = useQueryClient();
  const [showtimeId, setShowtimeId] = useState<string>('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [payment, setPayment] = useState<CounterPaymentMethod>('cash');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const { lockedSeats } = useSeatTracking();

  // Upcoming shows on the selected screen.
  const shows = useQuery({
    queryKey: ['boxoffice', 'shows', selectedScreenId],
    queryFn: () => adminApi.listShowtimesByScreen(selectedScreenId, { page: 1, limit: 100 }),
    enabled: !!selectedScreenId,
  });
  const upcoming = useMemo(() => {
    const list = (shows.data?.showtimes ?? []) as unknown as { _id: string; startTime: string; endTime?: string; movieId?: unknown; format?: string }[];
    const now = Date.now();
    return list.filter((s) => new Date(s.endTime ?? s.startTime).getTime() > now).sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [shows.data]);

  useEffect(() => {
    if (!upcoming.some((s) => s._id === showtimeId)) setShowtimeId(upcoming[0]?._id ?? '');
  }, [upcoming, showtimeId]);

  // Seat state for the chosen show (+ live updates from online bookings).
  const details = useQuery({
    queryKey: ['boxoffice', 'details', showtimeId],
    queryFn: () => bookingsApi.getShowtimeDetails(showtimeId),
    enabled: !!showtimeId,
  });
  useEffect(() => {
    if (!showtimeId) return;
    return bookingSocket.watchShowtime(showtimeId, () => { void details.refetch(); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showtimeId]);
  useEffect(() => {
    if (details.data) bookingSocket.initializeSeats(details.data.reservations || []);
    setSelected(new Set());
  }, [details.data]);

  const sales = useQuery({
    queryKey: ['boxoffice', 'sales', showtimeId],
    queryFn: () => adminApi.listCounterSales(showtimeId),
    enabled: !!showtimeId,
  });

  const showtime = details.data?.showtime as unknown as { screenId?: { layout?: LayoutRow[] }; pricingOverrides?: PricingOverride[]; startTime: string; movieId?: unknown; format?: string } | undefined;
  const layout = showtime?.screenId?.layout;
  const prices = useMemo(() => tierPrices(showtime?.pricingOverrides), [showtime]);
  const tiers = useMemo(() => seatTiers(layout), [layout]);
  const sections = useMemo(() => tierSections(layout, prices), [layout, prices]);
  const total = [...selected].reduce((sum, id) => sum + (prices[tiers.get(id) ?? 'standard'] ?? 0), 0);

  const counts = useMemo(() => {
    let sold = 0, held = 0;
    for (const s of Object.values(lockedSeats)) { if (s === SeatStatus.BOOKED) sold++; else if (s === SeatStatus.LOCKED) held++; }
    return { capacity: tiers.size, sold, held, free: Math.max(0, tiers.size - sold - held) };
  }, [lockedSeats, tiers]);

  const toggle = useCallback((id: string) => {
    const status = lockedSeats[id];
    if (status === SeatStatus.BOOKED || status === SeatStatus.LOCKED) return;
    setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, [lockedSeats]);

  const refresh = () => { void qc.invalidateQueries({ queryKey: ['boxoffice'] }); };

  const sell = useMutation({
    mutationFn: () => adminApi.createCounterSale(showtimeId, {
      seatIds: [...selected],
      paymentMethod: payment,
      ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
      ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
    }),
    onSuccess: (res) => {
      const sale = res.data;
      toast.success(`Sold ${sale.seatIds.length} ${sale.seatIds.length === 1 ? 'seat' : 'seats'} for ${formatINR(sale.total)}.`);
      if (showtime) printReceipt(sale, showLabel(showtime), PAYMENT_OPTIONS.find((p) => p.value === payment)?.label ?? payment, customerName.trim() || undefined);
      setSelected(new Set()); setCustomerName(''); setCustomerPhone('');
      refresh();
    },
    onError: (e) => { toast.error(errorMessage(e)); refresh(); },
  });

  const voidSale = useMutation({
    mutationFn: (id: string) => adminApi.voidCounterSale(id),
    onSuccess: () => { toast.success('Sale cancelled. The seats are available again.'); refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const askVoid = async (sale: CounterSale) => {
    if (await confirmDialog({ title: 'Cancel this sale?', message: `Seats ${sale.seatIds.join(', ')} become available to book again. Refund the customer at the counter.`, confirmText: 'Cancel sale' })) voidSale.mutate(sale.transactionId);
  };

  return (
    <>
      <SEO title="Box office" description="Sell tickets at the counter and keep online availability in sync." />
      <PageHeader
        icon={<Ticket className="h-5 w-5" />}
        title="Box office"
        description="Sell tickets at your counter. Seats you sell here are instantly shown as sold online. No platform fee applies."
      />
      <ContextBar />

      {!selectedScreenId ? (
        <Panel><EmptyState title="Choose a cinema and screen" description="Pick them above to start selling." /></Panel>
      ) : (
        <QueryState isLoading={shows.isLoading} error={shows.error} isEmpty={upcoming.length === 0} emptyText="No upcoming shows on this screen" emptyDescription="Add a showtime first, then sell tickets for it here." onRetry={() => void shows.refetch()}>
          <div className="space-y-5">
            <Field label="Show">
              <Dropdown value={showtimeId || null} onChange={setShowtimeId} label="Show" options={upcoming.map((s) => ({ value: s._id, label: showLabel(s) }))} />
            </Field>

            <Grid cols={4}>
              <StatCard label="Available" value={counts.free} hint={`of ${counts.capacity} seats`} tone="good" />
              <StatCard label="Sold" value={counts.sold} hint="online and at the counter" />
              <StatCard label="Counter tickets" value={sales.data?.data.summary.tickets ?? 0} />
              <StatCard label="Counter takings" value={formatINR(sales.data?.data.summary.revenue ?? 0)} hint="collected by you" />
            </Grid>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
              <Panel padded={false} className="flex h-[70vh] min-h-[420px] flex-col overflow-hidden">
                <div className="border-b border-line px-4 py-3"><SeatLegend sections={sections} /></div>
                <div className="min-h-0 flex-1">
                  <QueryState isLoading={details.isLoading} error={details.error} onRetry={() => void details.refetch()}>
                    <SeatMap sections={sections} selectedIds={selected} lockedSeats={lockedSeats} prices={prices} onSeatClick={toggle} />
                  </QueryState>
                </div>
              </Panel>

              <div className="space-y-5">
                <Panel title="New sale" description={selected.size ? `${selected.size} ${selected.size === 1 ? 'seat' : 'seats'}: ${[...selected].sort().join(', ')}` : 'Tap seats on the map to add them.'}>
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <p className="text-sm font-medium text-ink/90">Payment</p>
                      <SegmentedControl label="Payment method" value={payment} onChange={setPayment} options={PAYMENT_OPTIONS} />
                    </div>
                    <Field label="Customer name" hint="Optional, printed on the receipt"><Input value={customerName} maxLength={80} onChange={(e) => setCustomerName(e.target.value)} /></Field>
                    <Field label="Phone" hint="Optional"><Input value={customerPhone} maxLength={20} inputMode="tel" onChange={(e) => setCustomerPhone(e.target.value)} /></Field>
                    <div className="flex items-baseline justify-between border-t border-line pt-4">
                      <span className="text-sm text-muted">Total to collect</span>
                      <span className="text-2xl font-semibold tabular-nums text-ink">{formatINR(total)}</span>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="ghost" disabled={!selected.size} onClick={() => setSelected(new Set())}>Clear</Button>
                      <Button block size="lg" loading={sell.isPending} disabled={!selected.size} onClick={() => sell.mutate()}>
                        Mark {selected.size || ''} as sold
                      </Button>
                    </div>
                  </div>
                </Panel>

                <Panel title="Counter sales" description="Only you can see these.">
                  <QueryState isLoading={sales.isLoading} error={sales.error} isEmpty={!sales.data?.data.sales.length} emptyText="No counter sales yet">
                    <ul className="-my-2 divide-y divide-line">
                      {sales.data?.data.sales.map((s) => (
                        <li key={s.transactionId} className="flex items-start gap-3 py-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-ink">{s.seatIds.join(', ')}</p>
                            <p className="text-xs text-muted">
                              {new Date(s.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                              {s.counter?.customerName ? ` · ${s.counter.customerName}` : ''}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm tabular-nums text-ink">{formatINR(s.total)}</p>
                            <Badge value="info" label={PAYMENT_OPTIONS.find((p) => p.value === s.counter?.paymentMethod)?.label ?? 'Cash'} />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Button size="sm" variant="ghost" aria-label="Print receipt" onClick={() => showtime && printReceipt(s, showLabel(showtime), s.counter?.paymentMethod ?? 'cash', s.counter?.customerName)}><Printer className="h-4 w-4" /></Button>
                            <Button size="sm" variant="ghost" aria-label="Cancel sale" loading={voidSale.isPending && voidSale.variables === s.transactionId} disabled={voidSale.isPending} onClick={() => void askVoid(s)}>{!(voidSale.isPending && voidSale.variables === s.transactionId) && <Undo2 className="h-4 w-4" />}</Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </QueryState>
                </Panel>
              </div>
            </div>
          </div>
        </QueryState>
      )}
    </>
  );
};
