import React from 'react';
import { motion } from 'framer-motion';
import { PRIORITY_COLORS, STATUS_BADGE_TONE, STATUS_LABEL } from '../constants.js';
import { Badge } from '../../../../components/ui/index.js';
import { UnreadBadge } from '../ui/UnreadBadge.js';
import type { Issue } from '../types.js';

export interface IssueListItemProps {
  issue: Issue;
  selected: boolean;
  unreadCount: number;
  onSelect: (issue: Issue) => void;
}

export const IssueListItem: React.FC<IssueListItemProps> = React.memo(({ issue, selected, unreadCount, onSelect }) => {
  return (
    <motion.button
      layoutId={`ticket-${issue._id}`}
      onClick={() => onSelect(issue)}
      className={`w-full text-left px-3 py-2.5 flex-shrink-0 rounded-ui border transition-colors ${
        selected
          ? 'bg-primary/8 border-primary/40'
          : 'bg-transparent border-transparent hover:bg-surface'
      }`}
    >
      <div className="flex justify-between items-start mb-1">
        <span className={`text-xs font-medium px-1.5 py-px rounded border ${PRIORITY_COLORS[issue.priority]}`}>{issue.priority}</span>
        <div className="flex items-center gap-1.5">
          <UnreadBadge count={unreadCount} />
          <span className="text-xs font-mono text-muted">#{issue._id.slice(-6)}</span>
        </div>
      </div>
      <h4 className={`text-sm mb-1 line-clamp-1 break-words leading-snug ${unreadCount > 0 ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>
        {issue.title}
      </h4>
      <div className="flex justify-between items-center gap-2 text-xs text-muted">
        <span>{issue.category}</span>
        <Badge value={STATUS_BADGE_TONE[issue.status] ?? 'closed'} label={STATUS_LABEL[issue.status] ?? issue.status} />
      </div>
    </motion.button>
  );
});

IssueListItem.displayName = 'IssueListItem';
