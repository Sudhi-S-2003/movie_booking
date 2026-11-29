import React, { memo, useState } from 'react';
import { Copy, Check, X } from 'lucide-react';
import type { ChatInvite } from '../../../services/api/chat.api.js';
import { buildInviteUrl } from './utils/inviteUrl.js';
import { Badge, Button } from '../../../components/ui/index.js';
import { formatExpiry, formatUses } from './utils/formatExpiry.js';
import { confirmDialog } from '../../../utils/confirm.js';

interface InviteRowProps {
  invite:  ChatInvite;
  onRevoke: (id: string) => Promise<void>;
}

/** Single invite link row — copy URL + revoke. */
export const InviteRow = memo(({ invite, onRevoke }: InviteRowProps) => {
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const url = buildInviteUrl(invite.token);

  const expiresAt = invite.expiresAt ? new Date(invite.expiresAt).getTime() : null;
  const isExpired = expiresAt !== null && expiresAt <= Date.now();
  const isExhausted = invite.maxUses !== null && invite.usesCount >= invite.maxUses;
  const isLive = !invite.revoked && !isExpired && !isExhausted;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const handleRevoke = async () => {
    if (revoking) return;
    if (!(await confirmDialog({ title: 'Revoke this invite link?', message: 'Anyone with this link will no longer be able to join.', confirmText: 'Revoke', tone: 'danger' }))) return;
    setRevoking(true);
    try {
      await onRevoke(invite._id);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <tr>
      <td className="max-w-[16rem]">
        <code className="block truncate font-mono text-xs text-ink" title={url}>{url}</code>
      </td>
      <td>
        <StatusBadge revoked={invite.revoked} expired={isExpired} exhausted={isExhausted} />
      </td>
      <td className="whitespace-nowrap text-muted">{formatUses(invite.usesCount, invite.maxUses)}</td>
      <td className="whitespace-nowrap text-muted">{formatExpiry(invite.expiresAt)}</td>
      <td className="text-right">
        <div className="flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleCopy()}
            disabled={!isLive}
            title="Copy invite link"
            aria-label="Copy invite link"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
          {!invite.revoked && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => void handleRevoke()}
              disabled={revoking}
              title="Revoke invite"
              aria-label="Revoke invite"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
});

InviteRow.displayName = 'InviteRow';

const StatusBadge: React.FC<{ revoked: boolean; expired: boolean; exhausted: boolean }> = ({
  revoked, expired, exhausted,
}) => {
  if (revoked) return <Badge value="rejected" label="Revoked" />;
  if (expired) return <Badge value="closed" label="Expired" />;
  if (exhausted) return <Badge value="pending" label="Used up" />;
  return <Badge value="active" label="Active" />;
};
