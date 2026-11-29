import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck, UserRound, Mail, BadgeCheck } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { oauthApi } from '../../services/api/platform.api.js';
import { useAuthStore } from '../../store/authStore.js';
import { useBrandName } from '../tenancy/useTenant.js';
import { Button, Notice, QueryState } from '../../components/ui/index.js';
import { errorMessage } from '../platform/format.js';

/** Authorization request parameters forwarded verbatim to the API. */
const PARAM_KEYS = ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'nonce'] as const;

const SCOPE_TEXT: Record<string, { icon: typeof UserRound; text: string }> = {
  openid: { icon: BadgeCheck, text: 'Confirm who you are' },
  profile: { icon: UserRound, text: 'See your name, username and profile picture' },
  email: { icon: Mail, text: 'See your email address' },
};

/**
 * "Sign in with <platform>" consent screen. External apps send users to
 * /oauth/authorize?...; after approval the browser returns to the app with
 * a one-time code. Cancel returns `error=access_denied`, per OAuth 2.0.
 */
export const ConsentPage = () => {
  const [search] = useSearchParams();
  const brand = useBrandName();
  const user = useAuthStore((s) => s.user);
  const params = useMemo(() => {
    const out: Record<string, string> = {};
    for (const k of PARAM_KEYS) {
      const v = search.get(k);
      if (v) out[k] = v;
    }
    return out;
  }, [search]);

  const info = useQuery({ queryKey: ['oauth', 'consent', params], queryFn: () => oauthApi.describe(params), retry: false });
  const approve = useMutation({
    mutationFn: () => oauthApi.approve(params),
    onSuccess: ({ redirectTo }) => window.location.assign(redirectTo),
  });

  const deny = () => {
    // Only redirect back once the server has validated the redirect URI.
    if (!info.data) return;
    const url = new URL(params.redirect_uri!);
    url.searchParams.set('error', 'access_denied');
    if (params.state) url.searchParams.set('state', params.state);
    window.location.assign(url.toString());
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <SEO title="Sign in" description={`Sign in with ${brand}`} />
      <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 sm:p-8">
        <p className="mb-6 flex items-center gap-2 text-sm text-muted"><ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden /> Sign in with {brand}</p>
        <QueryState isLoading={info.isLoading} error={info.error}>
          {info.data && (
            <>
              <h1 className="text-xl font-semibold text-ink">
                <span className="text-primary">{info.data.appName}</span> wants to access your account
              </h1>
              <p className="mt-1 text-sm text-muted">by {info.data.publisher} · returns you to <span className="font-mono">{info.data.redirectHost}</span></p>
              <p className="mt-4 rounded-ui bg-surface-2 px-3 py-2 text-sm text-muted">Signed in as <strong className="text-ink">{user?.name}</strong> ({user?.email})</p>
              <ul className="mt-5 space-y-3">
                {info.data.scopes.map((s) => {
                  const item = SCOPE_TEXT[s];
                  if (!item) return null;
                  const Icon = item.icon;
                  return <li key={s} className="flex items-center gap-3 text-sm text-ink"><Icon className="h-4 w-4 text-muted" aria-hidden />{item.text}</li>;
                })}
              </ul>
              {approve.error && <div className="mt-4"><Notice tone="error">{errorMessage(approve.error)}</Notice></div>}
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Button className="flex-1" loading={approve.isPending} onClick={() => approve.mutate()}>Allow</Button>
                <Button variant="secondary" className="flex-1" onClick={deny} disabled={approve.isPending}>Cancel</Button>
              </div>
              <p className="mt-5 text-xs text-muted">You can review apps you’ve signed in to from your account security settings.</p>
            </>
          )}
        </QueryState>
      </div>
    </main>
  );
};
