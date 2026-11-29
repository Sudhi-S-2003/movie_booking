import { toast } from '../../../utils/toast.js';
import { memo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { ChatAvatar } from '../components/ui/ChatAvatar.js';
import { Badge, Button } from '../../../components/ui/index.js';
import type { JoinRequestWithUser } from '../../../services/api/chat.api.js';

interface JoinRequestRowProps {
  request: JoinRequestWithUser;
  onApprove: (requestId: string) => Promise<void>;
  onReject: (requestId: string) => Promise<void>;
}

/** Single pending-request row with approve / reject actions. */
export const JoinRequestRow = memo(({ request, onApprove, onReject }: JoinRequestRowProps) => {
  const [busy, setBusy] = useState<null | 'approve' | 'reject'>(null);

  const act = async (which: 'approve' | 'reject') => {
    if (busy) return;
    setBusy(which);
    try {
      if (which === 'approve') { await onApprove(request._id); toast.success('Request approved'); }
      else { await onReject(request._id); toast.success('Request declined'); }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <tr>
      <td>
        <div className="flex min-w-0 items-center gap-3">
          <ChatAvatar participant={request.user} size="md" />
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{request.user.name}</p>
            <p className="truncate text-xs text-muted">@{request.user.username}</p>
          </div>
        </div>
      </td>
      <td className="max-w-xs">
        {request.message ? (
          <p className="line-clamp-3 break-words text-muted">“{request.message}”</p>
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="text-right">
        {request.status === 'pending' ? (
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" onClick={() => void act('approve')} disabled={busy !== null} loading={busy === 'approve'}>
              <Check className="h-4 w-4" />
              {busy === 'approve' ? 'Approving…' : 'Approve'}
            </Button>
            <Button size="sm" variant="danger" onClick={() => void act('reject')} disabled={busy !== null} loading={busy === 'reject'}>
              <X className="h-4 w-4" />
              {busy === 'reject' ? 'Declining…' : 'Decline'}
            </Button>
          </div>
        ) : (
          <Badge value={request.status} label={request.status === 'approved' ? 'Approved' : 'Declined'} />
        )}
      </td>
    </tr>
  );
});

JoinRequestRow.displayName = 'JoinRequestRow';
