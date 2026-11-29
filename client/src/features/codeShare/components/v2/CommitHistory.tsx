import React from 'react';
import { GitCommit, GitBranch, ArrowLeft, Eye } from 'lucide-react';
import { Button } from '../../../../components/ui/index.js';

interface CommitV2 {
  _id: string;
  message: string;
  createdBy: string;
  createdAt: string;
  totalChanges: number;
  totalAdditions: number;
  totalDeletions: number;
}

interface CommitHistoryProps {
  commits: CommitV2[];
  activeCommitId: string | null;
  onCheckout: (commitId: string | null) => void;
  onInspectCommit: (commitId: string) => void;
}

export const CommitHistory: React.FC<CommitHistoryProps> = ({ commits, activeCommitId, onCheckout, onInspectCommit }) => {
  return (
    <div className="flex flex-col h-full bg-transparent">
      {/* Commits Explorer Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-line">
        <span className="text-sm font-medium text-muted flex items-center gap-1.5">
          <GitBranch size={12} className="text-muted" />
          Commit history ({commits.length})
        </span>

        {activeCommitId && (
          <Button variant="secondary" size="sm" onClick={() => onCheckout(null)} title="Return to latest">
            <ArrowLeft size={12} />
            Latest
          </Button>
        )}
      </div>

      {/* Commits Timeline List */}
      <div className="flex-1 overflow-y-auto py-3 px-3 space-y-3.5 custom-scrollbar relative">
        {/* Continuous vertical timeline connector line */}
        <div className="absolute left-6.5 top-5 bottom-5 w-[1px] bg-surface-2 pointer-events-none" />

        {commits.map((c, idx) => {
          const isSelected = activeCommitId === c._id || (activeCommitId === null && idx === 0);
          const shortHash = c._id.slice(-7);
          const formattedDate = new Date(c.createdAt).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });

          return (
            <div
              key={c._id}
              onClick={() => onCheckout(c._id)}
              className={`relative flex gap-3.5 p-3 rounded-xl border transition-all cursor-pointer ${
                isSelected
                  ? 'bg-background/60 border-line shadow-lg text-ink'
                  : 'bg-transparent border-transparent hover:border-line hover:bg-background/20 text-muted hover:text-ink'
              }`}
            >
              {/* Timeline Node */}
              <div className="relative z-10 flex-shrink-0 flex items-start pt-0.5">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center border transition-all ${
                    isSelected ? 'bg-primary border-primary text-button-fg shadow-md' : 'bg-background border-line text-muted'
                  }`}
                >
                  <GitCommit size={12} />
                </div>
              </div>

              {/* Commit Content */}
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-xs font-semibold truncate leading-tight select-none pr-1">{c.message}</h4>
                  <span className="font-mono text-xs px-1.5 py-0.5 bg-background border border-line rounded text-muted font-semibold select-all flex-shrink-0 shadow-inner">
                    {shortHash}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-muted font-normal mt-0.5">
                  <div className="truncate pr-2">
                    {c.createdBy} • {formattedDate}
                  </div>

                  {/* File stats additions/deletions indicator */}
                  <div className="flex items-center gap-1.5 flex-shrink-0 font-mono text-xs font-semibold">
                    {c.totalAdditions > 0 && <span className="text-emerald-500">+{c.totalAdditions}</span>}
                    {c.totalDeletions > 0 && <span className="text-rose-500">-{c.totalDeletions}</span>}
                  </div>
                </div>

                {/* Inspect/Diff button */}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectCommit(c._id);
                  }}
                  className="mt-1 self-start"
                >
                  <Eye size={12} />
                  View changes
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
