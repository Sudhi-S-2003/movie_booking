import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookOpen, Check, Copy, KeyRound, Lock, ShieldAlert } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { env } from '../../config/env.js';
import { cn } from '../../utils/cn.js';
import { useAuthStore } from '../../store/authStore.js';
import { dashboardPrefix } from '../platform/useAccount.js';
import { Button, DataTable, PageHeader, Panel, SegmentedControl } from '../../components/ui/index.js';
import { API_SERVICES, ERROR_CODES, type AuthKind, type EndpointDoc, type FieldDoc, type ServiceDoc } from './apiCatalog.js';

const BASE_URL = env.VITE_API_URL;

const METHOD_STYLES: Record<string, string> = {
  GET: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  POST: 'bg-button/15 text-primary border-primary/30',
  DELETE: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

const CodeBlock = ({ code, label }: { code: string; label?: string }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="overflow-hidden rounded-ui border border-line bg-background">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="text-xs text-muted">{label ?? 'Example'}</span>
        <Button variant="ghost" size="sm" onClick={copy} aria-label={`Copy ${label ?? 'code'}`}>
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="max-h-80 overflow-auto p-3 text-sm leading-relaxed text-ink"><code>{code}</code></pre>
    </div>
  );
};

const FieldTable = ({ title, fields }: { title: string; fields: FieldDoc[] }) => (
  <div>
    <h4 className="mb-2 text-xs font-semibold text-muted">{title}</h4>
    <div className="overflow-x-auto rounded-ui border border-line">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-3 py-2">Field</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Description</th></tr></thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f.name} className="align-top">
              <td className="px-3 py-2 font-mono text-sm text-ink">{f.name}{f.required && <span className="ml-1 text-rose-300" title="Required">*</span>}</td>
              <td className="px-3 py-2 font-mono text-xs text-primary">{f.type}</td>
              <td className="px-3 py-2 text-muted">{f.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);

/** How each auth kind is presented: badge text/colour and request headers. */
const AUTH_PRESENTATION: Record<AuthKind, { label: string; tone: string; curlHeaders: string[]; jsHeaders: string[] }> = {
  apiKey: { label: 'API key (server-side)', tone: 'bg-amber-500/10 text-amber-200', curlHeaders: ["-H 'x-api-key: <KEY_ID>'", "-H 'x-api-secret: <KEY_SECRET>'"], jsHeaders: ["'x-api-key': process.env.API_KEY_ID", "'x-api-secret': process.env.API_KEY_SECRET"] },
  signedLink: { label: 'Signed link', tone: 'bg-violet-500/10 text-violet-200', curlHeaders: [], jsHeaders: [] },
  clientSecret: { label: 'Client secret (server-side)', tone: 'bg-amber-500/10 text-amber-200', curlHeaders: [], jsHeaders: [] },
  bearer: { label: 'Access token', tone: 'bg-button/10 text-primary', curlHeaders: ["-H 'Authorization: Bearer <ACCESS_TOKEN>'"], jsHeaders: ['Authorization: `Bearer ${accessToken}`'] },
  browser: { label: 'Browser redirect', tone: 'bg-emerald-500/10 text-emerald-200', curlHeaders: [], jsHeaders: [] },
};

/** curl + fetch samples generated from the endpoint definition. */
const samples = (ep: EndpointDoc) => {
  const presentation = AUTH_PRESENTATION[ep.auth];
  if (ep.auth === 'browser') {
    const example = `${window.location.origin}/oauth/authorize?` + new URLSearchParams({
      client_id: '<CLIENT_ID>', redirect_uri: 'https://yourapp.com/callback', response_type: 'code', scope: 'openid profile email',
      state: '<RANDOM_STATE>', code_challenge: '<BASE64URL_SHA256_OF_VERIFIER>', code_challenge_method: 'S256',
    }).toString();
    const js = `import { randomBytes, createHash } from 'node:crypto';\n\nconst verifier = randomBytes(32).toString('base64url'); // keep in the user's session\nconst challenge = createHash('sha256').update(verifier).digest('base64url');\nconst url = new URL('${window.location.origin}/oauth/authorize');\nurl.search = new URLSearchParams({\n  client_id: process.env.CLIENT_ID,\n  redirect_uri: 'https://yourapp.com/callback',\n  response_type: 'code',\n  scope: 'openid profile email',\n  state, // random, stored in the session\n  code_challenge: challenge,\n  code_challenge_method: 'S256',\n}).toString();\nres.redirect(url.toString());`;
    return { curl: example, js };
  }
  const url = `${BASE_URL}${ep.path.replace(':id', '<ID>')}`;
  const qs = ep.auth === 'signedLink' ? `?signature=<SIGNATURE>&expiresAt=<EXPIRES_AT>${ep.scope ? `&scope=${ep.scope}` : ''}` : '';
  const body = ep.exampleBody ? JSON.stringify(ep.exampleBody, null, 2) : null;
  const curl = [`curl -X ${ep.method} '${url}${qs}'`, ...presentation.curlHeaders, ...(body ? ["-H 'Content-Type: application/json'", `-d '${JSON.stringify(ep.exampleBody)}'`] : [])].join(' \\\n  ');
  const jsHeaders = [...presentation.jsHeaders, ...(body ? ["'Content-Type': 'application/json'"] : [])];
  const js = `const res = await fetch('${url}${qs}', {\n  method: '${ep.method}',${jsHeaders.length ? `\n  headers: {\n    ${jsHeaders.join(',\n    ')},\n  },` : ''}${body ? `\n  body: JSON.stringify(${body.replace(/\n/g, '\n  ')}),` : ''}\n});\nconst json = await res.json();`;
  return { curl, js };
};

const EndpointCard = ({ ep }: { ep: EndpointDoc }) => {
  const [tab, setTab] = useState<'curl' | 'js'>('curl');
  const { curl, js } = useMemo(() => samples(ep), [ep]);
  return (
    <article id={ep.id} className="scroll-mt-24 rounded-card border border-line bg-surface-2 p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-md border px-2 py-0.5 font-mono text-xs font-semibold', METHOD_STYLES[ep.method])}>{ep.method}</span>
        <code className="break-all font-mono text-sm text-ink">{ep.path}</code>
        <span className={cn('ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs', AUTH_PRESENTATION[ep.auth].tone)}>
          {ep.auth === 'apiKey' || ep.auth === 'clientSecret' ? <KeyRound className="h-3 w-3" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
          {AUTH_PRESENTATION[ep.auth].label}{ep.scope ? ` · ${ep.scope}` : ''}
        </span>
      </header>
      <h3 className="mt-3 text-base font-semibold text-ink">{ep.title}</h3>
      <p className="mt-1 text-sm text-muted">{ep.description}</p>
      {ep.notes?.map((n) => <p key={n} className="mt-1 text-xs text-amber-200/80">{n}</p>)}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {ep.query && <FieldTable title="Query parameters" fields={ep.query} />}
          {ep.body && <FieldTable title="JSON body" fields={ep.body} />}
          {!ep.query && !ep.body && <p className="text-sm text-muted">No parameters.</p>}
        </div>
        <div className="min-w-0 space-y-3">
          <SegmentedControl<'curl' | 'js'> label="Code sample language" size="sm" value={tab} onChange={setTab}
            options={[{ value: 'curl', label: 'cURL' }, { value: 'js', label: 'JavaScript' }]} />
          <CodeBlock code={tab === 'curl' ? curl : js} label={ep.auth === 'browser' ? (tab === 'curl' ? 'Example URL' : 'Build the URL (Node)') : tab === 'curl' ? 'cURL' : 'JavaScript (Node 18+)'} />
          <CodeBlock code={JSON.stringify(ep.exampleResponse, null, 2)} label="Example response" />
        </div>
      </div>
    </article>
  );
};

const ServiceSection = ({ service }: { service: ServiceDoc }) => (
  <section id={service.id} className="scroll-mt-24 space-y-4" aria-labelledby={`${service.id}-title`}>
    <div>
      <h2 id={`${service.id}-title`} className="text-lg font-semibold text-ink">{service.name}</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">{service.summary}</p>
      <p className="mt-1 text-xs text-muted">API key category: <code className="text-muted">{service.apiKeyCategory}</code> · Service must be enabled on your account.</p>
    </div>
    {service.endpoints.map((ep) => <EndpointCard key={ep.id} ep={ep} />)}
  </section>
);

/**
 * Developer documentation for the public API. Content comes from
 * `apiCatalog.ts`; legacy routes (/api-docs/chat …) scroll to their section.
 */
export const ApiDocsPage = () => {
  const { section } = useParams();
  const role = useAuthStore((s) => s.user?.role);
  const prefix = dashboardPrefix(role);

  useEffect(() => {
    if (!section) return;
    const id = section === 'code-share-v2' ? 'code-share-v2' : section;
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [section]);

  return (
    <div>
      <PageHeader title="API reference" description="Connect platform services to your own apps: call endpoints from your server with an API key, and give your users signed links." icon={<BookOpen className="h-5 w-5" aria-hidden />} />
      <SEO title="API reference" description="Public API reference" />
      <div className="space-y-8">
        <nav aria-label="API sections" className="flex flex-wrap gap-2">
          {[{ id: 'overview', name: 'Overview' }, ...API_SERVICES, { id: 'errors', name: 'Errors' }].map((s) => (
            <a key={s.id} href={`#${s.id}`} className="rounded-ui border border-line bg-surface-2 px-3 py-1.5 text-sm text-ink hover:bg-ink/10">{s.name}</a>
          ))}
        </nav>

        <section id="overview" className="scroll-mt-24 grid gap-4 lg:grid-cols-2">
          <Panel title="Base URL">
            <CodeBlock code={BASE_URL} label="All paths below are relative to" />
          </Panel>
          <Panel title="Authentication">
            <p className="text-sm text-muted">
              Create a key per service on the <Link className="text-primary underline" to={`${prefix}/api-keys`}>API Keys</Link> page. Send it in headers from your <strong>server only</strong> — never in the URL, request body, or browser code.
            </p>
            <div className="mt-3"><CodeBlock code={'x-api-key: <KEY_ID>\nx-api-secret: <KEY_SECRET>'} label="Headers" /></div>
          </Panel>
          <Panel title="Signed links">
            <p className="text-sm text-muted">
              Key-authenticated calls return a <code>signedUrl</code> you can embed (iframe or link) for your end user. Links expire (max 7 days) and carry a scope:
              <strong> read</strong> links can only view; <strong>write</strong> links can also edit. The scope is part of the signature, so a read link can’t be upgraded.
            </p>
          </Panel>
          <Panel title="Responses & billing">
            <p className="text-sm text-muted">Every response is JSON with <code>success</code>. Usage is metered per service and charged to the key owner’s wallet (prepaid) or invoice (postpaid) at your account’s price.</p>
            <div className="mt-3"><CodeBlock code={JSON.stringify({ success: false, code: 'INSUFFICIENT_FUNDS', message: 'Insufficient wallet balance', details: {} }, null, 2)} label="Error shape" /></div>
          </Panel>
        </section>

        {API_SERVICES.map((s) => <ServiceSection key={s.id} service={s} />)}

        <section id="errors" className="scroll-mt-24">
          <Panel title="Errors">
            <DataTable>
                <thead><tr><th>Status</th><th>Code</th><th>Meaning</th></tr></thead>
                <tbody>
                  {ERROR_CODES.map((e) => (
                    <tr key={e.status}><td className="font-mono text-ink">{e.status}</td><td className="font-mono text-xs text-primary">{e.code}</td><td className="text-muted">{e.meaning}</td></tr>
                  ))}
                </tbody>
              </DataTable>
            <p className="mt-3 flex items-start gap-2 text-xs text-muted"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden /> If a key secret is exposed, revoke the key on the API Keys page immediately and create a new one.</p>
          </Panel>
        </section>
      </div>
    </div>
  );
};
