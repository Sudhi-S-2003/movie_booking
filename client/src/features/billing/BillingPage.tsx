import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { billingApi } from '../../services/api/platform.api.js';
import { formatMoney } from '../../utils/money.js';
import { toast } from '../../utils/toast.js';
import { useBilling } from '../../providers/billingContext.js';
import type { BillingSummary, Invoice, UsageChannel, UsageFilters, UsageRecord } from '../../types/platform.js';
import { Badge, Button, DataTable, Dropdown, Input, PageHeader, Pager, Panel, QueryState, StatCard, Tabs } from '../../components/ui/index.js';
import { errorMessage, formatDate } from '../platform/format.js';
import { printInvoice } from './invoicePrint.js';
import { BillingDetailsPanel } from './BillingDetailsPanel.js';

const TABS = ['usage', 'ledger', 'invoices'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = { usage: 'Usage', ledger: 'Wallet history', invoices: 'Invoices' };

const AccountStats = ({ summary }: { summary: BillingSummary }) => {
  const a = summary.account;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Billing mode" value={a.isUnlimited ? 'Unlimited' : a.mode === 'prepaid' ? 'Prepaid' : 'Postpaid'} hint={a.state === 'frozen' ? 'Spending frozen' : undefined} tone={a.state === 'frozen' ? 'warn' : 'default'} />
      <StatCard label="Wallet balance" value={a.isUnlimited ? '∞' : formatMoney(a.balance)} tone={!a.isUnlimited && a.mode === 'prepaid' && a.balance <= 0 ? 'bad' : 'default'} />
      {a.mode === 'postpaid' ? (
        <>
          <StatCard label="Current cycle (unbilled)" value={formatMoney(a.unbilled)} hint={`Cycle closes on day ${a.cycleDay}`} />
          <StatCard label="Outstanding invoices" value={formatMoney(a.outstanding)} hint={a.availableCredit !== null ? `${formatMoney(a.availableCredit)} credit available` : 'No credit limit'} tone={a.outstanding > 0 ? 'warn' : 'default'} />
        </>
      ) : (
        <>
          <StatCard label="Earnings (lifetime)" value={formatMoney(a.lifetimeEarnings)} tone="good" />
          <StatCard label="Pending earnings" value={formatMoney(a.pendingEarnings)} hint="From postpaid customers, credited when they pay" />
        </>
      )}
    </div>
  );
};

const SOURCE_LABELS: Record<UsageChannel, string> = { app: 'App', guest: 'Guest chat', api: 'API', bot: 'Chatbot' };
const TIER_LABELS: Record<string, string> = {
  direct: '1:1 chat', guest: 'Guest link chat', 'group-lt5': 'Group, under 5', 'group-lt25': 'Group, 5–24',
  'group-lt100': 'Group, 25–99', 'group-lt500': 'Group, 100–499', 'group-500': 'Group, 500+',
};
const SERVICE_LABELS: Record<string, string> = {
  chat: 'Chat', chatbot: 'Chatbot', auth: 'Authentication', 'code-share': 'Code Share', 'code-share-v2': 'Code Workspaces',
  'link-share': 'Link Share', 'url-preview': 'Link previews', image: 'Images', movies: 'Movies', support: 'Support', social: 'Social',
};
const serviceLabel = (key: string) => SERVICE_LABELS[key] ?? key;
/** Fractional units (0.125 steps) shown in full; whole units with thousands separators. */
const formatUnits = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
/** yyyy-mm-dd (date input) → start / end of that local day as ISO. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

/**
 * Balance before → after a charge, like a bank statement.
 *   prepaid    Wallet ₹10.00 → ₹9.99       (goes down)
 *   postpaid   Bill   ₹0.50  → ₹0.51       (goes up; invoiced when the cycle closes)
 *   unlimited  Unlimited → Unlimited
 */
const WalletChange = ({ u }: { u: UsageRecord }) => {
  if (u.unlimited) return <span>Unlimited → Unlimited</span>;
  if (u.balanceBefore === null || u.balanceBefore === undefined || u.balanceAfter === null || u.balanceAfter === undefined) return <span>—</span>;
  const postpaid = u.billingMode === 'postpaid';
  return (
    <span title={postpaid ? 'Current bill (invoiced when the billing cycle closes)' : 'Wallet balance'}>
      <span className="mr-1 text-[10px] uppercase tracking-wide">{postpaid ? 'Bill' : 'Wallet'}</span>
      {formatMoney(u.balanceBefore)} → <span className={postpaid ? 'font-medium text-amber-600 dark:text-amber-400' : 'font-medium text-ink'}>{formatMoney(u.balanceAfter)}</span>
    </span>
  );
};

const UsageTab = ({ services }: { services: string[] }) => {
  const [page, setPage] = useState(1);
  const [serviceKey, setServiceKey] = useState('');
  const [channel, setChannel] = useState<UsageChannel | ''>('');
  const [status, setStatus] = useState<UsageRecord['status'] | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filters: UsageFilters = {
    ...(serviceKey ? { serviceKey } : {}),
    ...(channel ? { channel } : {}),
    ...(status ? { status } : {}),
    ...(dayStart(from) ? { from: dayStart(from)! } : {}),
    ...(dayEnd(to) ? { to: dayEnd(to)! } : {}),
  };
  const filtered = Object.keys(filters).length > 0;
  // Any filter change starts again from page 1.
  const set = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };
  const clear = () => { setServiceKey(''); setChannel(''); setStatus(''); setFrom(''); setTo(''); setPage(1); };

  const q = useQuery({
    queryKey: ['billing', 'usage', page, filters],
    queryFn: () => billingApi.usage({ page, ...filters }),
    placeholderData: (prev) => prev, // keep rows while the next page / filter loads
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Dropdown<string>
          label="Service" size="sm" value={serviceKey}
          options={[{ value: '', label: 'All services' }, ...services.map((s) => ({ value: s, label: serviceLabel(s) }))]}
          onChange={set(setServiceKey)}
        />
        <Dropdown<string>
          label="Source" size="sm" value={channel}
          options={[{ value: '', label: 'All sources' }, ...(Object.keys(SOURCE_LABELS) as UsageChannel[]).map((c) => ({ value: c, label: SOURCE_LABELS[c] }))]}
          onChange={set((v: string) => setChannel(v as UsageChannel | ''))}
        />
        <Dropdown<string>
          label="Status" size="sm" value={status}
          options={[{ value: '', label: 'Any status' }, { value: 'settled', label: 'Settled' }, { value: 'unbilled', label: 'Unbilled' }, { value: 'invoiced', label: 'Invoiced' }]}
          onChange={set((v: string) => setStatus(v as UsageRecord['status'] | ''))}
        />
        <Input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => set(setFrom)(e.target.value)} />
        <Input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => set(setTo)(e.target.value)} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted" aria-live="polite">
          {q.data
            ? <>
                <span className="font-semibold text-ink">{formatMoney(q.data.summary.amount)}</span>
                {' '}across {q.data.summary.count.toLocaleString('en-IN')} charge{q.data.summary.count === 1 ? '' : 's'}
                {' · '}{formatUnits(q.data.summary.units)} units
              </>
            : 'Loading…'}
        </p>
        {filtered && <button type="button" onClick={clear} className="text-xs font-medium text-primary hover:underline">Clear filters</button>}
      </div>

      <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!q.data?.items.length} emptyText={filtered ? 'No charges match these filters' : 'No usage yet'} onRetry={() => void q.refetch()}>
        <DataTable>
          <thead>
            <tr><th>When</th><th>Service</th><th>Source</th><th className="text-right">Units</th><th className="text-right">Unit price</th><th className="text-right">Total</th><th className="text-right">Balance before → after</th><th>Status</th></tr>
          </thead>
          <tbody>
            {q.data?.items.map((u) => (
              <tr key={u._id}>
                <td className="whitespace-nowrap text-muted">{formatDate(u.createdAt)}</td>
                <td>
                  <div className="font-medium text-ink">{serviceLabel(u.serviceKey)}</div>
                  {u.priceTier && <div className="text-xs text-muted">{TIER_LABELS[u.priceTier] ?? u.priceTier}</div>}
                </td>
                <td>
                  <div>{SOURCE_LABELS[u.source?.channel ?? 'app']}</div>
                  {(u.source?.label || u.description) && (
                    <div className="max-w-[16rem] truncate text-xs text-muted" title={u.source?.label ?? u.description}>
                      {u.source?.label ?? u.description}
                    </div>
                  )}
                </td>
                <td className="text-right tabular-nums">{formatUnits(u.units)}</td>
                <td className="text-right tabular-nums">{formatMoney(u.unitPrice)}</td>
                <td className="text-right tabular-nums">
                  <div className="font-semibold">{formatMoney(u.total)}</div>
                  {/* Unlimited accounts see the value, clearly marked as not charged. */}
                  {u.unlimited && <div className="text-xs text-muted">not charged</div>}
                </td>
                <td className="whitespace-nowrap text-right text-xs tabular-nums text-muted">
                  <WalletChange u={u} />
                </td>
                <td><Badge value={u.status} /></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        <Pager page={page} totalPages={q.data?.pagination.totalPages ?? 1} onChange={setPage} />
      </QueryState>
    </div>
  );
};

const LedgerTab = () => {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['billing', 'ledger', page], queryFn: () => billingApi.ledger({ page }) });
  return (
    <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!q.data?.items.length} emptyText="No wallet movements yet" onRetry={() => void q.refetch()}>
      <DataTable>
          <thead>
            <tr><th>When</th><th>Description</th><th>Type</th><th className="text-right">Amount</th><th className="text-right">Balance after</th></tr>
          </thead>
          <tbody>
            {q.data?.items.map((e) => (
              <tr key={e._id}>
                <td className="text-muted">{formatDate(e.createdAt)}</td>
                <td>{e.description}</td>
                <td><Badge value={e.kind} /></td>
                <td className={`text-right tabular-nums font-semibold ${e.direction === 'credit' ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {e.direction === 'credit' ? '+' : '−'}{formatMoney(e.amount)}
                </td>
                <td className="text-right tabular-nums text-muted">{e.balanceAfter === null ? '∞' : formatMoney(e.balanceAfter)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      <Pager page={page} totalPages={q.data?.pagination.totalPages ?? 1} onChange={setPage} />
    </QueryState>
  );
};

const InvoicesTab = () => {
  const qc = useQueryClient();
  const { refresh } = useBilling();
  const q = useQuery({ queryKey: ['billing', 'invoices'], queryFn: () => billingApi.invoices({}) });
  const pay = useMutation({
    mutationFn: (inv: Invoice) => billingApi.payInvoice(inv._id, 'wallet'),
    onSuccess: () => {
      toast.success('Invoice paid');
      void qc.invalidateQueries({ queryKey: ['billing'] });
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!q.data?.items.length} emptyText="No invoices. Postpaid accounts receive one at the end of each cycle." onRetry={() => void q.refetch()}>
      <ul className="divide-y divide-line">
        {q.data?.items.map((inv) => (
          <li key={inv._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="font-semibold">{inv.number}</p>
              <p className="text-xs text-muted">
                {new Date(inv.periodStart).toLocaleDateString()} – {new Date(inv.periodEnd).toLocaleDateString()} · due {new Date(inv.dueAt).toLocaleDateString()}
                {typeof inv.userId === 'object' && ` · ${inv.userId.name}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-right">
                <span className="tabular-nums font-bold">{formatMoney(inv.total)}</span>
                {inv.tax && inv.tax.kind !== 'none' && (
                  <div className="text-xs text-muted">incl. GST {formatMoney(inv.tax.total)}</div>
                )}
              </div>
              <Badge value={inv.status} />
              <Button variant="ghost" onClick={() => { if (!printInvoice(inv)) toast.error('Allow pop-ups to print or save the invoice'); }}>
                Print / PDF
              </Button>
              {inv.status === 'issued' && (
                <Button variant="secondary" loading={pay.isPending && pay.variables?._id === inv._id} onClick={() => pay.mutate(inv)}>Pay from wallet</Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </QueryState>
  );
};

export const BillingPage = () => {
  const [tab, setTab] = useState<Tab>('usage');
  const summary = useQuery({ queryKey: ['billing', 'summary'], queryFn: billingApi.summary });

  return (
    <div>
      <PageHeader title="Wallet and billing" description="Your balance, usage charges, wallet history and invoices." icon={<Wallet className="h-5 w-5" aria-hidden />} />
      <SEO title="Wallet & Billing" description="Wallet balance, usage and invoices." />
      <div className="space-y-6">
        <QueryState isLoading={summary.isLoading} error={summary.error} onRetry={() => void summary.refetch()}>
          {summary.data && <AccountStats summary={summary.data} />}
          {summary.data?.account.frozenReason === 'overdue' && (
            <p role="alert" className="mt-4 rounded-ui border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
              Spending is paused because an invoice is overdue. Pay it below (or top up your wallet; it is paid automatically within the hour).
            </p>
          )}
          {summary.data && summary.data.usageByService.length > 0 && (
            <Panel title="Spending by service (last 30 days)" className="mt-6">
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {summary.data.usageByService.map((u) => (
                  <li key={u._id} className="flex justify-between rounded-ui bg-surface-2 px-3 py-2 text-sm">
                    <span>{serviceLabel(u._id)}</span><span className="tabular-nums font-semibold">{formatMoney(u.total)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </QueryState>

        <Panel>
          <Tabs<Tab> label="Billing sections" className="mb-5" value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: TAB_LABELS[t] }))} />
          {tab === 'usage' && <UsageTab services={[...new Set([...(summary.data?.usageByService ?? []).map((u) => u._id), ...Object.keys(SERVICE_LABELS)])]} />}
          {tab === 'ledger' && <LedgerTab />}
          {tab === 'invoices' && <InvoicesTab />}
        </Panel>
        {summary.data && <BillingDetailsPanel account={summary.data.account} />}
        <p className="text-xs text-muted">
          Need more credit? Your provider can transfer credit to your wallet. Online card payments are not enabled on this platform yet.
        </p>
      </div>
    </div>
  );
};
