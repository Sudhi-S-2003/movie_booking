import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { manageApi } from '../../services/api/platform.api.js';
import { DataTable, PageHeader, Pager, Panel, QueryState } from '../../components/ui/index.js';
import { formatDate } from '../platform/format.js';

export const AuditPage = () => {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['manage', 'audit', page], queryFn: () => manageApi.audit({ page, limit: 30 }) });
  return (
    <div>
      <PageHeader title="Activity log" description="A permanent record of important changes to accounts, services, pricing, wallets and billing." icon={<ScrollText className="h-5 w-5" aria-hidden />} />
      <SEO title="Audit log" description="Privileged action history" />
      <Panel>
        <QueryState isLoading={q.isLoading} error={q.error} isEmpty={!q.data?.items.length} emptyText="No activity recorded yet" onRetry={() => void q.refetch()}>
          <DataTable>
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Item</th><th>Details</th></tr></thead>
              <tbody className="align-top">
                {q.data?.items.map((e) => (
                  <tr key={e._id}>
                    <td className="text-muted whitespace-nowrap">{formatDate(e.createdAt)}</td>
                    <td>{e.actorId ? `${e.actorId.name} (${e.actorRole})` : e.actorRole}</td>
                    <td className="font-mono text-xs">{e.action}</td>
                    <td className="font-mono text-xs">{e.targetType}{e.targetId ? `:${e.targetId.slice(-8)}` : ''}</td>
                    <td className="max-w-[320px] truncate font-mono text-xs text-muted" title={e.changes ? JSON.stringify(e.changes) : ''}>{e.changes ? JSON.stringify(e.changes) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          <Pager page={page} totalPages={q.data?.pagination.totalPages ?? 1} onChange={setPage} />
        </QueryState>
      </Panel>
    </div>
  );
};
