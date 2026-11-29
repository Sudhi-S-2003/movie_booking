import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppWindow, Copy, KeyRound, Plus } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { oauthApi, type OAuthAppRecord } from '../../services/api/platform.api.js';
import { toast } from '../../utils/toast.js';
import { confirmDialog } from '../../utils/confirm.js';
import { useAuthStore } from '../../store/authStore.js';
import { dashboardPrefix } from '../platform/useAccount.js';
import { Badge, Button, Field, IconButton, Input, Notice, PageHeader, Panel, QueryState, Textarea } from '../../components/ui/index.js';
import { errorMessage, formatDate } from '../platform/format.js';

const APPS_KEY = ['oauth', 'apps'] as const;

const parseUris = (raw: string) => raw.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

const copy = (text: string, label: string) =>
  void navigator.clipboard.writeText(text).then(() => toast.success(`${label} copied`), () => toast.error('Copy failed'));

/** Shown once after creating an app or rotating its secret. */
const SecretNotice = ({ clientId, secret, onDone }: { clientId: string; secret: string; onDone: () => void }) => (
  <Panel title="Save your client secret">
    <Notice tone="warning">This is the only time the secret is shown. Store it in your server’s secret manager — never in browser or mobile code.</Notice>
    <dl className="mt-4 grid gap-3 text-sm">
      {[['Client ID', clientId], ['Client secret', secret]].map(([label, value]) => (
        <div key={label}>
          <dt className="mb-1 text-xs text-muted">{label}</dt>
          <dd className="flex items-center gap-2">
            <code className="flex-1 break-all rounded-ui bg-background px-3 py-2 font-mono text-sm">{value}</code>
            <IconButton variant="secondary" onClick={() => copy(value!, label!)} label={`Copy ${label}`}><Copy className="h-4 w-4" aria-hidden /></IconButton>
          </dd>
        </div>
      ))}
    </dl>
    <Button className="mt-4" onClick={onDone}>I’ve saved it</Button>
  </Panel>
);

const CreateAppForm = ({ onCreated, onCancel }: { onCreated: (clientId: string, secret: string) => void; onCancel: () => void }) => {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [uris, setUris] = useState('');
  const create = useMutation({
    mutationFn: () => oauthApi.createApp({ name, redirectUris: parseUris(uris) }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: APPS_KEY }); onCreated(r.client.clientId, r.clientSecret); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); create.mutate(); };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="App name" hint="Shown to people on the sign-in consent screen."><Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Redirect URLs" hint="One per line. Must match exactly. https only (http allowed for localhost).">
        <Textarea required rows={3} value={uris} onChange={(e) => setUris(e.target.value)} placeholder="https://yourapp.com/auth/callback" className="font-mono" />
      </Field>
      <div className="flex gap-2"><Button type="submit" loading={create.isPending}>Create app</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
};

const AppRow = ({ app, onSecret }: { app: OAuthAppRecord; onSecret: (clientId: string, secret: string) => void }) => {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: APPS_KEY });
  const rotate = useMutation({
    mutationFn: () => oauthApi.rotateSecret(app.id),
    onSuccess: (r) => onSecret(app.clientId, r.clientSecret),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revoke = useMutation({
    mutationFn: () => oauthApi.revokeApp(app.id),
    onSuccess: () => { toast.success('App revoked; its tokens no longer work'); refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-4">
      <div className="min-w-0 space-y-1">
        <p className="font-semibold text-ink">{app.name} {app.revoked && <Badge value="closed" label="Revoked" />}</p>
        <p className="flex items-center gap-2 text-xs text-muted">
          <code className="font-mono">{app.clientId}</code>
          <button type="button" onClick={() => copy(app.clientId, 'Client ID')} className="text-primary hover:underline">Copy</button>
        </p>
        <ul className="text-xs text-muted">{app.redirectUris.map((u) => <li key={u} className="break-all font-mono">{u}</li>)}</ul>
        <p className="text-xs text-muted">Created {formatDate(app.createdAt)}</p>
      </div>
      {!app.revoked && (
        <div className="flex gap-2">
          <Button variant="secondary" loading={rotate.isPending} onClick={async () => {
            if (!(await confirmDialog({ title: 'Rotate the secret?', message: 'The old secret stops working immediately.', tone: 'warning', confirmText: 'Rotate secret' }))) return;
            rotate.mutate();
          }}>
            <KeyRound className="h-4 w-4" aria-hidden /> Rotate secret
          </Button>
          <Button variant="danger" loading={revoke.isPending} onClick={async () => {
            if (!(await confirmDialog({ title: `Revoke ${app.name}?`, message: 'People can no longer sign in with it.', tone: 'danger', confirmText: 'Revoke' }))) return;
            revoke.mutate();
          }}>Revoke</Button>
        </div>
      )}
    </li>
  );
};

/** Developers register apps that offer "Sign in with <platform>". */
export const OAuthAppsPage = () => {
  const role = useAuthStore((s) => s.user?.role);
  const q = useQuery({ queryKey: APPS_KEY, queryFn: oauthApi.apps });
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<{ clientId: string; secret: string } | null>(null);

  return (
    <div>
      <PageHeader title="Sign-in apps" description="Let people sign in to your own website or app with their account here. Each sign-in is charged to your wallet." icon={<AppWindow className="h-5 w-5" aria-hidden />}
        actions={!creating && !secret ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden /> New app</Button> : null} />
      <SEO title="Sign-in apps" description="Manage OAuth apps" />
      <div className="space-y-6">
        {secret && <SecretNotice clientId={secret.clientId} secret={secret.secret} onDone={() => setSecret(null)} />}
        {creating && !secret && (
          <Panel title="Register an app">
            <CreateAppForm onCancel={() => setCreating(false)} onCreated={(clientId, s) => { setCreating(false); setSecret({ clientId, secret: s }); }} />
          </Panel>
        )}
        <Panel title="Your apps" actions={<Link to={`${dashboardPrefix(role)}/api-docs/sign-in`} className="text-sm text-primary hover:underline">Integration guide</Link>}>
          <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!q.data?.length} emptyText="No apps yet. Create one to add “Sign in” to your site." onRetry={() => void q.refetch()}>
            <ul className="divide-y divide-line">{q.data?.map((a) => <AppRow key={a.id} app={a} onSecret={(clientId, s) => setSecret({ clientId, secret: s })} />)}</ul>
          </QueryState>
        </Panel>
      </div>
    </div>
  );
};
