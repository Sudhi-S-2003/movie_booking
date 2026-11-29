import { GroupBotPanel } from './GroupBotPanel.js';
import { useCallback, useMemo, useState } from 'react';
import { dashboardPrefix } from '../../platform/useAccount.js';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Inbox, Settings, UserPlus, Users, X } from 'lucide-react';
import { chatApi } from '../../../services/api/chat.api.js';
import type { ConversationMember } from '../../../services/api/chat.api.js';
import { useAuthStore } from '../../../store/authStore.js';
import { SEO } from '../../../components/common/SEO.js';
import { Button, DataTable, Notice, PageContainer, PageHeader, Panel } from '../../../components/ui/index.js';
import { useChatMembers } from './hooks/useChatMembers.js';
import { MemberRow } from './MemberRow.js';
import { MembersSkeleton } from './MembersSkeleton.js';
import { MembersEmpty } from './MembersEmpty.js';
import { MembersPagination } from './MembersPagination.js';
import { AddMembersModal } from './AddMembersModal.js';
import { ManageInvitesPanel } from '../invitations/ManageInvitesPanel.js';
import { PublicNameForm } from '../invitations/PublicNameForm.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { toast } from '../../../utils/toast.js';

const PAGE_LIMIT = 15;

/**
 * `/{role}/chat/:conversationId/members`
 *
 * Roster page for a group conversation with add/remove management.
 * State is split into focused hooks and child components; this page
 * orchestrates navigation, permissions, and member mutations.
 */
export const ChatMembersPage = () => {
  const { conversationId = '' } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const {
    members,
    conversation,
    pagination,
    page,
    loading,
    error,
    goToPage,
    reload,
  } = useChatMembers(conversationId, PAGE_LIMIT);

  const [actionError, setActionError] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);

  const backPath = useMemo(() => {
    const prefix = dashboardPrefix(user?.role);
    return `${prefix}/chat/${conversationId}`;
  }, [user, conversationId]);

  const currentUserId = user?.id ?? null;
  const isOwnerMe = !!(conversation && currentUserId && conversation.createdBy === currentUserId);
  const isGroup = conversation?.type === 'group';
  const canManage = isOwnerMe && isGroup;

  const handleRemove = useCallback(async (member: ConversationMember) => {
    if (!conversationId || busyMemberId) return;

    const confirmMsg = member.isYou
      ? 'Leave this group? You will no longer receive messages from this conversation.'
      : `Remove ${member.name} from the group?`;
    const ok = await confirmDialog({
      title: member.isYou ? 'Leave this group?' : `Remove ${member.name}?`,
      message: confirmMsg,
      confirmText: member.isYou ? 'Leave group' : 'Remove',
      tone: 'danger',
    });
    if (!ok) return;

    setBusyMemberId(member._id);
    setActionError(null);
    try {
      await chatApi.removeParticipant(conversationId, member._id);
      toast.success(member.isYou ? 'You left the group' : `${member.name} was removed`);
      if (member.isYou) {
        navigate(backPath);
        return;
      }
      // Step back a page if the current one just emptied out.
      const shouldStepBack = members.length === 1 && page > 1;
      await reload(shouldStepBack ? page - 1 : page);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to remove member';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBusyMemberId(null);
    }
  }, [conversationId, busyMemberId, navigate, backPath, members.length, page, reload]);

  const handleAdded = useCallback(async () => {
    setAddOpen(false);
    await reload(1);
  }, [reload]);

  return (
    <PageContainer>
      <SEO title="Group members" description={`Manage the members of ${conversation?.title || 'this group chat'}.`} />
      <PageHeader
        icon={<Users className="h-5 w-5" />}
        title="Members"
        description={conversation?.title ? `People in ${conversation.title}` : 'People in this conversation'}
        breadcrumbs={[{ label: 'Chat', to: backPath }, { label: 'Members' }]}
        actions={
          <>
            {canManage && (
              <>
                <Button size="sm" onClick={() => setAddOpen(true)}>
                  <UserPlus className="h-4 w-4" /> Add members
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate(`${backPath.replace(/\/chat\/[^/]+$/, '')}/chat/${conversationId}/join-requests`)}
                >
                  <Inbox className="h-4 w-4" /> Join requests
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setManageOpen((v) => !v)}>
                  <Settings className="h-4 w-4" /> {manageOpen ? 'Hide settings' : 'Group settings'}
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => navigate(backPath)}>
              <ArrowLeft className="h-4 w-4" /> Back to chat
            </Button>
          </>
        }
      />

      {error ? (
        <Notice tone="error" title="Couldn't load members">{error}</Notice>
      ) : (
        <div className="space-y-6">
          {canManage && manageOpen && (
            <Panel title="Group settings" description="Public name, invite links and bot for this group.">
              <div className="space-y-6">
                <PublicNameForm
                  conversationId={conversationId}
                  initialValue={conversation?.publicName ?? null}
                />
                <div className="h-px bg-line" />
                <ManageInvitesPanel conversationId={conversationId} />
                <div className="h-px bg-line" />
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-ink">Bot</h3>
                  <GroupBotPanel conversationId={conversationId} />
                </div>
              </div>
            </Panel>
          )}

          {actionError && (
            <div className="flex items-start gap-2">
              <div className="flex-1">
                <Notice tone="error">{actionError}</Notice>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setActionError(null)} aria-label="Dismiss error">
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          <Panel
            title={`${pagination.total} ${pagination.total === 1 ? 'member' : 'members'}`}
            {...(pagination.totalPages > 1 && { description: `Page ${pagination.page} of ${pagination.totalPages}` })}
          >
            {loading ? (
              <MembersSkeleton rows={PAGE_LIMIT} />
            ) : members.length === 0 ? (
              <MembersEmpty />
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th className="hidden md:table-cell">Joined</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <MemberRow
                      key={m._id}
                      member={m}
                      canManage={canManage}
                      isGroup={isGroup}
                      isBusy={busyMemberId === m._id}
                      onRemove={handleRemove}
                    />
                  ))}
                </tbody>
              </DataTable>
            )}

            {pagination.totalPages > 1 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted">
                  Showing {members.length} of {pagination.total}
                </p>
                <MembersPagination
                  page={pagination.page}
                  totalPages={pagination.totalPages}
                  disabled={loading}
                  onChange={goToPage}
                  size="lg"
                />
              </div>
            )}
          </Panel>
        </div>
      )}

      <AddMembersModal
        open={addOpen && canManage}
        conversationId={conversationId}
        onClose={() => setAddOpen(false)}
        onAdded={handleAdded}
      />
    </PageContainer>
  );
};
