import React from 'react';
import { FileText } from 'lucide-react';
import type { Issue } from '../types.js';

interface Props {
  issue: Issue;
}

const STAMP = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The ticket's original description, pinned at the top of the thread as a card. */
export const IssueDescriptionCard: React.FC<Props> = ({ issue }) => (
  <div className="mb-4 flex justify-center">
    <div className="w-full min-w-0 max-w-[560px] overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <FileText size={13} aria-hidden /> Original request
        </span>
        <span className="text-[11px] tabular-nums text-muted">
          {STAMP.format(new Date(issue.createdAt)).replace(/\b(AM|PM)\b/g, (m) => m.toLowerCase())}
        </span>
      </div>
      <p className="px-3 py-2.5 text-sm leading-relaxed text-ink whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
        {issue.description}
      </p>
    </div>
  </div>
);
