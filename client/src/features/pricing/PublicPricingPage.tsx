import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { servicesApi } from '../../services/api/platform.api.js';
import { formatMoney } from '../../utils/money.js';
import { useAuthStore } from '../../store/authStore.js';
import { SITE_CONFIG } from '../../config/site.config.js';
import { dashboardPrefix } from '../platform/useAccount.js';
import { Badge, QueryState } from '../../components/ui/index.js';

/**
 * Public pay-as-you-go price list. Shows the platform base price per unit;
 * accounts under a reseller see their reseller's prices on their Services page.
 */
export const PublicPricingPage = () => {
  const { isAuthenticated, user } = useAuthStore();
  const q = useQuery({ queryKey: ['services', 'public'], queryFn: servicesApi.publicCatalog });
  const services = q.data ?? [];
  const categories = [...new Set(services.map((s) => s.category))];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
      <SEO title="Pricing" description={`Pay-as-you-go pricing for ${SITE_CONFIG.name} services.`} />
      <header className="mx-auto max-w-2xl text-center">
        <h1 className="text-3xl font-semibold text-ink sm:text-4xl">Simple, usage-based pricing</h1>
        <p className="mt-3 text-base text-muted">
          One account, every service. Enable what you need and pay only for what you use — prepaid from your wallet or invoiced monthly.
        </p>
        <ul className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted">
          {['No subscription required', 'Prepaid or postpaid billing', 'Resell to your own customers'].map((t) => (
            <li key={t} className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-emerald-400" aria-hidden />{t}</li>
          ))}
        </ul>
        <div className="mt-6">
          {isAuthenticated ? (
            <Link to={`${dashboardPrefix(user?.role)}/services`} className="inline-flex rounded-ui bg-button px-5 py-2.5 text-sm font-semibold text-button-fg hover:brightness-110">Manage my services</Link>
          ) : (
            <Link to="/register" className="inline-flex rounded-ui bg-button px-5 py-2.5 text-sm font-semibold text-button-fg hover:brightness-110">Create a free account</Link>
          )}
        </div>
      </header>

      <div className="mt-10">
        <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!services.length} emptyText="No services are available yet." onRetry={() => void q.refetch()}>
          <div className="space-y-8">
            {categories.map((cat) => (
              <section key={cat} aria-labelledby={`price-${cat}`}>
                <h2 id={`price-${cat}`} className="mb-3 text-base font-semibold capitalize text-ink">{cat}</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {services.filter((s) => s.category === cat).map((s) => (
                    <article key={s.key} className="flex flex-col rounded-card border border-line bg-surface p-5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-semibold text-ink">{s.name}</h3>
                        {s.status === 'beta' && <Badge value="beta" />}
                      </div>
                      <p className="mt-1 flex-1 text-sm text-muted">{s.description}</p>
                      <p className="mt-4 text-ink">
                        {s.unitPrice === 0
                          ? <span className="text-xl font-semibold">Free</span>
                          : (
                            <>
                              {s.tiers && <span className="text-sm text-muted">from </span>}
                              <span className="text-xl font-semibold tabular-nums">{formatMoney(s.fromPrice ?? s.unitPrice)}</span>
                              <span className="text-sm text-muted"> / {s.unitLabel}</span>
                            </>
                          )}
                      </p>
                      {s.tiers && (
                        <details className="mt-3 text-sm">
                          <summary className="cursor-pointer font-medium text-primary">See all prices</summary>
                          <ul className="mt-2 space-y-1">
                            {s.tiers.map((t) => (
                              <li key={t.key} className="flex justify-between gap-3">
                                <span className="text-muted">{t.label}</span>
                                <span className="tabular-nums">{formatMoney(t.unitPrice)}</span>
                              </li>
                            ))}
                          </ul>
                          {s.key === 'chat' && (
                            <p className="mt-2 text-xs text-muted">
                              A text up to 100 characters is 1 {s.unitLabel} (250 → 2, 500 → 3, 1,000 → 4 …). Emoji 0.5, cards 1.25, image 2, file 3.
                            </p>
                          )}
                        </details>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </QueryState>
      </div>

      <p className="mt-10 text-center text-xs text-muted">
        Prices exclude applicable taxes. If you buy through a reseller, your reseller sets your price.
      </p>
    </div>
  );
};
