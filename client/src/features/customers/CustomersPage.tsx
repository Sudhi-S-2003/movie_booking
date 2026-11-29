import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, UserPlus, Wallet } from "lucide-react";
import { WalletTopUpModal } from "../billing/WalletTopUpModal.js";
import { SEO } from '../../components/common/SEO.js';
import { manageApi, type CreateUserBody } from '../../services/api/platform.api.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { toast } from '../../utils/toast.js';
import type { Role } from '../../types/platform.js';
import { useAccount, can, isStaffRole, ROLE_LABELS, dashboardPrefix } from '../platform/useAccount.js';
import { Badge, Button, DataTable, Field, Input, Dropdown, PageHeader, Pager, Panel, QueryState, SearchInput } from '../../components/ui/index.js';
import { errorMessage, formatDate } from '../platform/format.js';

const CreateAccountForm = ({ onDone, canCreateReseller }: { onDone: () => void; canCreateReseller: boolean }) => {
  const qc = useQueryClient();
  const [form, setForm] = useState<CreateUserBody>({ name: '', username: '', email: '', password: '', role: 'user' });
  const create = useMutation({
    mutationFn: () => manageApi.createUser(form),
    onSuccess: (acc) => {
      toast.success(`${acc.name} created`);
      void qc.invalidateQueries({ queryKey: ['manage', 'users'] });
      onDone();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const set = (k: keyof CreateUserBody) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e: FormEvent) => { e.preventDefault(); create.mutate(); };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Full name"><Input required value={form.name} onChange={set('name')} autoComplete="off" /></Field>
      <Field label="Username" hint="3–30 letters, numbers or underscores"><Input required value={form.username} onChange={set('username')} pattern="[A-Za-z0-9_]{3,30}" /></Field>
      <Field label="Email"><Input required type="email" value={form.email} onChange={set('email')} /></Field>
      <Field label="Initial password" hint="8+ characters with a letter and a number. Share it securely."><Input required type="password" minLength={8} value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>
      {canCreateReseller && (
        <Field label="Account type">
          <Dropdown<'user' | 'reseller'> label="Account type" value={form.role} onChange={(v) => setForm((f) => ({ ...f, role: v }))}
            options={[{ value: 'user', label: 'Customer' }, { value: 'reseller', label: 'Reseller' }]} />
        </Field>
      )}
      <div className="flex items-end gap-2 sm:col-span-2">
        <Button type="submit" loading={create.isPending}>Create account</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
};

export const CustomersPage = () => {
  const { data: me } = useAccount();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [funding, setFunding] = useState<{ id: string; name: string; username: string } | null>(null);
  const canFund = can(me, 'wallet.transfer') || can(me, 'wallet.mint');
  const search = useDebounce(q, 300);
  const staff = isStaffRole(me?.role);

  const list = useQuery({
    queryKey: ['manage', 'users', search, role, page],
    queryFn: () => manageApi.listUsers({ ...(search ? { q: search } : {}), ...(role ? { role } : {}), page, limit: 20 }),
    enabled: !!me,
  });
  const prefix = dashboardPrefix(me?.role);
  const title = staff ? 'Accounts' : 'Customers';

  return (
    <div>
      <PageHeader
        title={title}
        icon={<Users className="h-5 w-5" aria-hidden />}
        description={staff ? 'Every account on the platform.' : 'Accounts you provide services to.'}
        actions={can(me, 'users.create') && !creating ? <Button onClick={() => setCreating(true)}><UserPlus className="h-4 w-4" aria-hidden /> New account</Button> : null}
      />
      <SEO title={title} description="Manage accounts" />
      <div className="space-y-6">
        {creating && (
          <Panel title="New account">
            <CreateAccountForm onDone={() => setCreating(false)} canCreateReseller={can(me, 'resellers.create_sub') || can(me, 'resellers.promote')} />
          </Panel>
        )}
        <Panel>
          <div className="mb-4 flex flex-wrap gap-3">
            <SearchInput label="Search accounts" placeholder="Search name, email or username" value={q} onChange={(v) => { setQ(v); setPage(1); }} className="max-w-xs" />
            {staff && (
              <Dropdown<Role | ''> label="Filter by role" className="w-44" value={role} onChange={(v) => { setRole(v); setPage(1); }}
                options={[{ value: '', label: 'All roles' }, ...(Object.keys(ROLE_LABELS) as Role[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))]} />
            )}
          </div>
          <QueryState isLoading={list.isLoading} error={list.error} isEmpty={!list.data?.items.length} emptyText={search ? 'No matching accounts' : 'No accounts yet'} onRetry={() => void list.refetch()}>
            <DataTable>
                <thead>
                  <tr><th>Account</th><th>Role</th><th>Status</th><th>Joined</th>{canFund && <th className="text-right">Wallet</th>}</tr>
                </thead>
                <tbody>
                  {list.data?.items.map((u) => (
                    <tr key={u.id} className="hover:bg-surface-2">
                      <td>
                        <Link to={`${prefix}/customers/${u.id}`} className="font-semibold text-ink hover:text-primary">{u.name}</Link>
                        <p className="text-xs text-muted">@{u.username} · {u.email}</p>
                      </td>
                      <td>{ROLE_LABELS[u.role]}{u.isProtected && ' · protected'}</td>
                      <td><Badge value={u.status} /></td>
                      <td className="text-muted">{formatDate(u.createdAt)}</td>
                      {canFund && (
                        <td className="text-right">
                          {!u.isProtected && <Button size="sm" variant="secondary" onClick={() => setFunding({ id: u.id, name: u.name, username: u.username })}><Wallet className="h-4 w-4" aria-hidden />Top up</Button>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            <Pager page={page} totalPages={list.data?.pagination.totalPages ?? 1} onChange={setPage} />
          </QueryState>
        </Panel>
      </div>
      {funding && <WalletTopUpModal open account={funding} onClose={() => setFunding(null)} />}
    </div>
  );
};
