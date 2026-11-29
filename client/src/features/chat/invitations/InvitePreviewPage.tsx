import { toast } from '../../../utils/toast.js';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LogIn, ShieldOff, UserPlus } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { useAuthStore } from '../../../store/authStore.js';
import { chatApi } from '../../../services/api/chat.api.js';
import { ApiError } from '../../../services/api/http.js';
import { PublicChatCard } from '../public/PublicChatCard.js';
import { getConversationPath } from '../public/utils/resolveChatPath.js';
import { useInvitePreview } from './hooks/useInvitePreview.js';
import { Button, Notice, Panel, QueryState } from '../../../components/ui/index.js';
import { formatExpiry, formatUses } from './utils/formatExpiry.js';

/**
 * `/chat/invite/:token`
 *
 * Invite link landing page. Shows the conversation preview + an Accept CTA
 * (or Sign-In CTA if anonymous). Members get redirected straight into the
 * chat.
 */
export const InvitePreviewPage = () => {

  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const { data, loading, status, error, refetch } = useInvitePreview(token);

  const [accepting,   setAccepting]   = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  // If the viewer is already a member, just take them to the chat.
  useEffect(() => {
    if (!data?.membership.isMember) return;
    navigate(
      getConversationPath(user?.role, data.conversation._id),
      { replace: true },
    );
  }, [data, navigate, user?.role]);

  const handleAccept = useCallback(async () => {
    if (accepting) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      const res = await chatApi.acceptInvite(token);
      toast.success('You joined the group');
      navigate(getConversationPath(user?.role, res.conversationId), { replace: true });
    } catch (e: unknown) {
      if (e instanceof ApiError) setAcceptError(e.message);
      else setAcceptError(e instanceof Error ? e.message : 'Failed to accept invite');
      // Refresh preview — the invite may have just expired.
      await refetch();
    } finally {
      setAccepting(false);
    }
  }, [accepting, navigate, refetch, token, user?.role]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <QueryState isLoading error={null}>{null}</QueryState>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 sm:p-6">
        <Panel className="w-full max-w-sm text-center">
          <ShieldOff className="mx-auto mb-3 h-8 w-8 text-rose-400" aria-hidden />
          <h1 className="text-base font-semibold text-ink">This invite isn't available</h1>
          <p className="mt-1 text-sm text-muted">{error ?? 'The link may have expired or been revoked.'}</p>
          <p className="mt-3 text-xs text-muted">Error {status ?? 500}</p>
        </Panel>
      </div>
    );
  }

  // The preview endpoint only returns group conversations, so this shape
  // lines up with what PublicChatCard expects.
  const conversation = {
    _id: data.conversation._id,
    type: data.conversation.type,
    title: data.conversation.title,
    avatarUrl: data.conversation.avatarUrl,
    publicName: data.conversation.publicName ?? '',
    participantCount: data.conversation.participantCount,
    createdAt: '',
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4 sm:p-6">
      <SEO
        title="Chat invite"
        description={`You've been invited to join ${data?.conversation?.title || 'a chat'}. Preview the group and join the conversation.`}
      />
      <PublicChatCard conversation={conversation}>
        <div className="space-y-4">
          <dl className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Expires</dt>
              <dd className="text-ink">{formatExpiry(data.invite.expiresAt)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Uses</dt>
              <dd className="text-ink">{formatUses(data.invite.usesCount, data.invite.maxUses)}</dd>
            </div>
          </dl>

          {acceptError && <Notice tone="error">{acceptError}</Notice>}

          {!data.membership.authenticated ? (
            <Button
              className="w-full"
              onClick={() => {
                const next = encodeURIComponent(`/chat/invite/${token}`);
                navigate(`/login?next=${next}`);
              }}
            >
              <LogIn className="h-4 w-4" /> Sign in to accept
            </Button>
          ) : (
            <Button className="w-full" onClick={() => void handleAccept()} disabled={accepting} loading={accepting}>
              <UserPlus className="h-4 w-4" />
              {accepting ? 'Joining…' : 'Accept invite'}
            </Button>
          )}
        </div>
      </PublicChatCard>
    </div>
  );
};
