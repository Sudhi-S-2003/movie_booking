import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Inbox } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { useAuthStore } from '../../../store/authStore.js';
import { Button, DataTable, Notice, PageContainer, PageHeader, Panel, QueryState } from '../../../components/ui/index.js';
import { MembersPagination } from '../members/MembersPagination.js';
import { chatApi } from '../../../services/api/chat.api.js';
import { ApiError } from '../../../services/api/http.js';
import { JoinRequestRow } from './JoinRequestRow.js';
import { useJoinRequests } from './hooks/useJoinRequests.js';
import { getChatPrefix } from '../public/utils/resolveChatPath.js';

type Status = 'pending' | 'approved' | 'rejected';

/**
 * `/{role}/chat/:conversationId/join-requests`
 *
 * Owner-only page to review/approve/reject join requests. Guards access by
 * first fetching the conversation owner — non-owners see a 403 message.
 */
export const JoinRequestsPage = () => {
  const { conversationId = '' } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [ownerCheck, setOwnerCheck] = useState<'loading' | 'owner' | 'forbidden'>('loading');
  const [checkError, setCheckError] = useState<string | null>(null);

  // Verify the caller owns this conversation before hitting join-requests APIs.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { conversation } = await chatApi.getConversation(conversationId);
        if (cancelled) return;
        const createdBy = (conversation as unknown as { createdBy?: string }).createdBy ?? null;
        const isOwner = !!user && !!createdBy && String(createdBy) === String(user.id);
        setOwnerCheck(isOwner ? 'owner' : 'forbidden');
      } catch (e: unknown) {
        if (cancelled) return;
        setCheckError(e instanceof ApiError ? e.message : 'Failed to load');
        setOwnerCheck('forbidden');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversationId, user]);

  const backPath = useMemo(() => `${getChatPrefix(user?.role)}/chat/${conversationId}/members`, [user?.role, conversationId]);

  const requests = useJoinRequests(conversationId);

  const handleFilter = useCallback(
    (status: Status) => {
      requests.setStatus(status);
    },
    [requests],
  );

  return (
    <PageContainer>
      <SEO title="Join requests" description="Review and manage pending join requests for your chat groups." />
      <PageHeader
        icon={<Inbox className="h-5 w-5" />}
        title="Join requests"
        description="Approve or decline people who asked to join this group."
        breadcrumbs={[{ label: 'Members', to: backPath }, { label: 'Join requests' }]}
        actions={
          <Button size="sm" variant="ghost" onClick={() => navigate(backPath)}>
            <ArrowLeft className="h-4 w-4" /> Back to members
          </Button>
        }
      />
      {ownerCheck === 'loading' ? (
        <QueryState isLoading error={null}>{null}</QueryState>
      ) : ownerCheck === 'forbidden' ? (
        <Notice tone="error" title="You can't view these requests">
          {checkError ?? 'Only the group owner can view join requests.'}
        </Notice>
      ) : (
        <Panel
          title={`${requests.pendingTotal} pending`}
          actions={
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
              {(['pending', 'approved', 'rejected'] as const).map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={requests.status === s ? 'primary' : 'secondary'}
                  aria-pressed={requests.status === s}
                  onClick={() => handleFilter(s)}
                >
                  {STATUS_LABEL[s]}
                </Button>
              ))}
            </div>
          }
        >
          {requests.error && (
            <div className="mb-4">
              <Notice tone="error">{requests.error}</Notice>
            </div>
          )}

          <QueryState
            isLoading={requests.loading}
            error={null}
            isEmpty={requests.requests.length === 0}
            emptyText={`No ${requests.status} requests right now.`}
          >
            <DataTable>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Message</th>
                  <th className="text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {requests.requests.map((r) => (
                  <JoinRequestRow key={r._id} request={r} onApprove={requests.approve} onReject={requests.reject} />
                ))}
              </tbody>
            </DataTable>
          </QueryState>

          {requests.pagination.totalPages > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-muted">
                Showing {requests.requests.length} of {requests.pagination.total}
              </p>
              <MembersPagination
                page={requests.pagination.page}
                totalPages={requests.pagination.totalPages}
                disabled={requests.loading}
                onChange={requests.goToPage}
                size="lg"
              />
            </div>
          )}
        </Panel>
      )}
    </PageContainer>
  );
};

const STATUS_LABEL: Record<Status, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Declined',
};
