import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { billingApi } from '../../services/api/platform.api.js';
import type { BillingAccountSummary } from '../../types/platform.js';
import { Button, Field, Input, Panel } from '../../components/ui/index.js';
import { formatMoney, toMicros } from '../../utils/money.js';
import { toast } from '../../utils/toast.js';
import { errorMessage } from '../platform/format.js';

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * Invoice details (name, GSTIN, address) and the daily budget for guest-link
 * chats (website visitors chat on your account; the cap stops a script from
 * draining it — empty = no cap).
 */
export const BillingDetailsPanel = ({ account }: { account: BillingAccountSummary }) => {
  const qc = useQueryClient();
  const [billingName, setName] = useState(account.billingName ?? '');
  const [gstin, setGstin] = useState(account.gstin ?? '');
  const [billingAddress, setAddress] = useState(account.billingAddress ?? '');
  const [cap, setCap] = useState(account.guestDailyCap != null ? String(account.guestDailyCap / 1_000_000) : '');
  useEffect(() => {
    setName(account.billingName ?? ''); setGstin(account.gstin ?? ''); setAddress(account.billingAddress ?? '');
    setCap(account.guestDailyCap != null ? String(account.guestDailyCap / 1_000_000) : '');
  }, [account.billingName, account.gstin, account.billingAddress, account.guestDailyCap]);

  const gstinValue = gstin.trim().toUpperCase();
  const gstinError = gstinValue && !GSTIN_RE.test(gstinValue) ? 'Enter a valid 15-character GSTIN' : undefined;
  const capMicros = cap.trim() === '' ? null : toMicros(cap);
  const capError = cap.trim() !== '' && capMicros === null ? 'Enter an amount like 50 or 12.50' : undefined;

  const save = useMutation({
    mutationFn: () => billingApi.updateSettings({
      billingName: billingName.trim() || null,
      gstin: gstinValue || null,
      billingAddress: billingAddress.trim() || null,
      guestDailyCap: capMicros,
    }),
    onSuccess: () => { toast.success('Billing details saved'); void qc.invalidateQueries({ queryKey: ['billing'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Panel title="Billing details" className="mt-6">
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => { e.preventDefault(); if (!gstinError && !capError) save.mutate(); }}
      >
        <Field label="Name on invoices" hint="Your legal or business name">
          <Input value={billingName} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Pvt Ltd" />
        </Field>
        <Field label="GSTIN (optional)" hint="Shown on invoices; decides CGST+SGST or IGST" error={gstinError}>
          <Input value={gstin} maxLength={15} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="22AAAAA0000A1Z5" />
        </Field>
        <Field label="Billing address" className="md:col-span-2">
          <Input value={billingAddress} maxLength={300} onChange={(e) => setAddress(e.target.value)} placeholder="Street, city, state, PIN" />
        </Field>
        {!account.isUnlimited && (
          <Field
            label="Daily limit for guest chats (₹)"
            hint={account.guestDailyCap != null
              ? `Website-guest chats stop for the day after ${formatMoney(account.guestDailyCap)}. Leave empty for no limit.`
              : 'Website-guest chats are billed to you. Leave empty for no limit.'}
            error={capError}
          >
            <Input inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} placeholder="No limit" />
          </Field>
        )}
        <div className="flex items-end md:col-span-2">
          <Button type="submit" loading={save.isPending} disabled={!!gstinError || !!capError}>Save details</Button>
        </div>
      </form>
    </Panel>
  );
};
