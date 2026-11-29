import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { servicesApi } from '../../services/api/platform.api.js';
import { toast } from '../../utils/toast.js';
import { formatMoney } from '../../utils/money.js';
import type { ServiceEntry, AccessReason } from '../../types/platform.js';
import { Badge, Button, PageHeader, QueryState } from '../../components/ui/index.js';
import { errorMessage } from '../platform/format.js';

const REASON_TEXT: Record<AccessReason, string> = {
  unknown_service: 'Unknown service',
  service_disabled: 'Temporarily unavailable on the platform',
  account_inactive: 'Your account is not active',
  not_assigned: 'Not included in your plan — ask your provider to enable it',
  provider_not_assigned: 'Your provider does not offer this service',
  not_enabled: 'Switched off',
};

const ServiceCard = ({ service }: { service: ServiceEntry }) => {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => servicesApi.setEnabled(service.key, enabled),
    onSuccess: (_d, enabled) => {
      toast.success(`${service.name} ${enabled ? 'enabled' : 'disabled'}`);
      void qc.invalidateQueries({ queryKey: ['services', 'mine'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const blocked = !service.allowed;
  return (
    <article className="flex flex-col justify-between gap-4 rounded-card border border-line bg-surface p-5">
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold text-ink">{service.name}</h3>
          <Badge value={service.usable ? 'active' : blocked ? 'disabled' : 'pending'} label={service.usable ? 'On' : blocked ? 'Unavailable' : 'Off'} />
        </div>
        <p className="text-sm text-muted">{service.description}</p>
        <p className="text-xs text-muted">
          {service.unitPrice === 0 ? 'Free' : service.unitPrice != null ? `${formatMoney(service.unitPrice)} per ${service.unitLabel}` : 'Price unavailable'}
          {service.status === 'beta' && ' · Beta'}
        </p>
        {!service.usable && service.reason && <p className="text-xs text-amber-400">{REASON_TEXT[service.reason]}</p>}
      </div>
      <div>
        {service.allowed && (
          <Button
            variant={service.enabled ? 'secondary' : 'primary'}
            loading={toggle.isPending}
            onClick={() => toggle.mutate(!service.enabled)}
            aria-label={`${service.enabled ? 'Disable' : 'Enable'} ${service.name}`}
          >
            {service.enabled ? 'Turn off' : 'Turn on'}
          </Button>
        )}
      </div>
    </article>
  );
};

export const ServicesPage = () => {
  const query = useQuery({ queryKey: ['services', 'mine'], queryFn: servicesApi.mine });
  const services = query.data ?? [];
  const categories = [...new Set(services.map((s) => s.category))];

  return (
    <div>
      <PageHeader title="Services" description="Turn on the services you need. Usage is charged to your wallet at the prices shown." icon={<Boxes className="h-5 w-5" aria-hidden />} />
      <SEO title="Services" description="Enable and manage platform services." />
      <QueryState isLoading={query.isLoading} error={query.error} isEmpty={!services.length} emptyText="No services are available to you yet." onRetry={() => void query.refetch()}>
        <div className="space-y-8">
          {categories.map((cat) => (
            <section key={cat} aria-labelledby={`cat-${cat}`}>
              <h2 id={`cat-${cat}`} className="mb-3 text-base font-semibold text-ink">{cat}</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {services.filter((s) => s.category === cat).map((s) => <ServiceCard key={s.key} service={s} />)}
              </div>
            </section>
          ))}
        </div>
      </QueryState>
    </div>
  );
};
