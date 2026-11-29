import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Input, Modal, Notice, SegmentedControl } from '../../components/ui/index.js';
import { billingApi } from '../../services/api/platform.api.js';
import { formatMoney, toMicros } from '../../utils/money.js';
import { toast } from '../../utils/toast.js';
import { errorMessage } from '../platform/format.js';
import { can, useAccount } from '../platform/useAccount.js';

type Method = 'transfer' | 'topup';

const QUICK = [100, 500, 1000, 5000];

/**
 * Add money to an account's wallet. Adapts to the caller:
 *  - "Record a payment" (platform owner, wallet.mint): adds funds received
 *    outside the platform; nothing is taken from any wallet; reference required.
 *  - "Transfer from my wallet" (resellers/staff, wallet.transfer): moves money
 *    from the caller's own wallet — shows the caller's balance and blocks
 *    amounts above it (the server enforces the same rule atomically).
 */
export const WalletTopUpModal = ({ open, onClose, account }: {
  open: boolean;
  onClose: () => void;
  account: { id: string; name: string; username?: string };
}) => {
  const qc = useQueryClient();
  const { data: me } = useAccount();
  const canMint = can(me, 'wallet.mint');
  const canTransfer = can(me, 'wallet.transfer');
  const [method, setMethod] = useState<Method>(canMint ? 'topup' : 'transfer');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => { if (open) { setAmount(''); setReference(''); setMethod(canMint ? 'topup' : 'transfer'); } }, [open, canMint]);

  const target = useQuery({ queryKey: ['billing', 'user', account.id], queryFn: () => billingApi.userSummary(account.id), enabled: open });
  const mine = useQuery({ queryKey: ['billing', 'summary'], queryFn: () => billingApi.summary(), enabled: open && method === 'transfer' });

  const micros = toMicros(amount) ?? 0;
  const myAccount = mine.data?.account as ({ balance: number; isUnlimited?: boolean } | undefined);
  const myBalance = myAccount?.balance ?? 0;
  const unlimited = Boolean(myAccount?.isUnlimited);
  const tooMuch = method === 'transfer' && !unlimited && micros > myBalance;
  const needsReference = method === 'topup' && reference.trim().length < 3;

  const submit = useMutation({
    mutationFn: () => {
      if (!micros) throw new Error('Enter an amount greater than zero');
      return method === 'topup'
        ? billingApi.topUp(account.id, micros, reference.trim())
        : billingApi.transfer(account.id, micros, 'Wallet top-up');
    },
    onSuccess: () => {
      toast.success(`Added ${formatMoney(micros)} to ${account.name}'s wallet.`);
      void qc.invalidateQueries({ queryKey: ['billing'] });
      void qc.invalidateQueries({ queryKey: ['manage'] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const methods = [
    ...(canMint ? [{ value: 'topup' as Method, label: 'Record a payment' }] : []),
    ...(canTransfer ? [{ value: 'transfer' as Method, label: 'From my wallet' }] : []),
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!submit.isPending}
      title="Top up wallet"
      description={`Add money to ${account.name}${account.username ? ` (@${account.username})` : ''}.`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submit.isPending}>Cancel</Button>
          <Button loading={submit.isPending} disabled={!micros || tooMuch || needsReference} onClick={() => submit.mutate()}>
            {micros ? `Add ${formatMoney(micros)}` : 'Add funds'}
          </Button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (micros && !tooMuch && !needsReference) submit.mutate(); }}>
        <div className="flex items-center justify-between rounded-ui bg-ink/[0.04] px-3 py-2 text-sm">
          <span className="text-muted">Current balance</span>
          <span className="font-medium tabular-nums text-ink">{target.isLoading ? '…' : formatMoney(target.data?.account.balance ?? 0)}</span>
        </div>

        {methods.length > 1 && <SegmentedControl label="How to add money" value={method} onChange={setMethod} options={methods} className="w-full" />}

        <Field label="Amount (₹)" required>
          <Input autoFocus inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {QUICK.map((q) => (
            <Button key={q} size="sm" variant="secondary" onClick={() => setAmount(String(q))}>₹{q.toLocaleString('en-IN')}</Button>
          ))}
        </div>

        {method === 'topup' ? (
          <Field label="Payment reference" required hint="Bank or payment gateway reference for the money you received.">
            <Input value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} placeholder="e.g. UPI ref 4512…" />
          </Field>
        ) : (
          <Notice tone={tooMuch ? 'error' : 'info'}>
            {unlimited
              ? 'This comes from your wallet. Your wallet is unlimited.'
              : <>This is taken from your wallet. You have <b className="tabular-nums">{mine.isLoading ? '…' : formatMoney(myBalance)}</b>{tooMuch ? ' — not enough for this amount.' : '.'}</>}
          </Notice>
        )}
      </form>
    </Modal>
  );
};
