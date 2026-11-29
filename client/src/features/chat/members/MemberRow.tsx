import { memo } from 'react';
import { Link } from 'react-router-dom';
import { Crown, LogOut, UserMinus } from 'lucide-react';
import { ChatAvatar } from '../components/ui/ChatAvatar.js';
import { formatJoinDate } from './utils/formatJoinDate.js';
import { Badge, Button } from '../../../components/ui/index.js';
import type { ConversationMember } from '../../../services/api/chat.api.js';

interface MemberRowProps {
  member: ConversationMember;
  /** The current caller is the group owner. */
  canManage: boolean;
  /** The conversation is a group (non-group rows never show remove/leave). */
  isGroup: boolean;
  /** This row is currently being acted on — disable its controls. */
  isBusy: boolean;
  onRemove: (member: ConversationMember) => void;
}

/**
 * Single member table row. Renders identity chips, bio, join date, and a
 * context-appropriate action:
 *   • Owner sees "Remove" on every non-owner, non-self row.
 *   • Any non-owner member sees "Leave" on their own row.
 *   • Owner row has no action (ownership transfer is out of scope).
 */
export const MemberRow = memo(({ member, canManage, isGroup, isBusy, onRemove }: MemberRowProps) => {
  const canRemoveOther = canManage && !member.isCreator && !member.isYou;
  const canLeave = isGroup && member.isYou && !member.isCreator;
  const showAction = canRemoveOther || canLeave;

  return (
    <tr>
      <td>
        <div className="flex min-w-0 items-center gap-3">
          <ChatAvatar participant={member} size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/user/${member.username}`}
                className="truncate font-medium text-ink transition-colors hover:text-primary"
              >
                {member.name}
              </Link>
              {member.isYou && <Badge value="beta" label="You" />}
              {member.isCreator && (
                <span className="inline-flex items-center gap-1">
                  <Crown className="h-3.5 w-3.5 text-amber-400" aria-hidden />
                  <Badge value="pending" label="Owner" />
                </span>
              )}
            </div>
            <p className="truncate text-xs text-muted">@{member.username}</p>
            {member.bio && <p className="mt-0.5 truncate text-xs text-muted">{member.bio}</p>}
          </div>
        </div>
      </td>
      <td className="hidden whitespace-nowrap tabular-nums text-muted md:table-cell">{formatJoinDate(member.joinedAt)}</td>
      <td className="text-right">
        {showAction && (
          <Button
            size="sm"
            variant={canLeave ? 'secondary' : 'danger'}
            onClick={() => onRemove(member)}
            disabled={isBusy}
            loading={isBusy}
            title={canLeave ? 'Leave this group' : 'Remove from group'}
          >
            {canLeave ? <LogOut className="h-4 w-4" /> : <UserMinus className="h-4 w-4" />}
            {canLeave ? 'Leave' : 'Remove'}
          </Button>
        )}
      </td>
    </tr>
  );
});

MemberRow.displayName = 'MemberRow';
