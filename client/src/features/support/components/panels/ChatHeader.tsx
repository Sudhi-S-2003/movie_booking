import React from 'react';
import { LifeBuoy, Loader2, X } from 'lucide-react';
import { STATUS_BADGE_TONE, STATUS_LABEL } from '../constants.js';
import { Badge } from '../../../../components/ui/index.js';
import type { Issue } from '../types.js';

interface ChatHeaderProps {
  issue: Issue;
  adminMode: boolean;
  onStatusChange: (s: string) => void | Promise<unknown>;
  onClose: () => void;
}

export const ChatHeader: React.FC<ChatHeaderProps> = ({ issue, adminMode, onStatusChange, onClose }) => (
  <div className="pl-11 pr-3 py-3 sm:pr-4 lg:pl-4 border-b border-line bg-surface-2 flex-shrink-0">
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-accent-blue/10 border border-accent-blue/20 flex items-center justify-center flex-shrink-0">
          <LifeBuoy size={15} className="text-accent-blue" />
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-sm text-ink truncate">{issue.title}</h3>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="text-xs text-muted">{issue.category}</span>
            <span className="text-muted/50 text-xs">·</span>
            <Badge value={STATUS_BADGE_TONE[issue.status] ?? 'closed'} label={STATUS_LABEL[issue.status] ?? issue.status} />
            <span className="text-muted/50 text-xs">·</span>
            <span className="text-xs font-mono text-muted">#{issue._id.slice(-6)}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {adminMode ? (
          <>
            {issue.status !== 'RESOLVED' && <StatusButton label="Resolve" color="green" onClick={() => onStatusChange('RESOLVED')} />}
            {issue.status !== 'CLOSED' && <StatusButton label="Close" color="red" onClick={() => onStatusChange('CLOSED')} />}
            {(issue.status === 'RESOLVED' || issue.status === 'CLOSED') && (
              <StatusButton label="Re-open" color="blue" onClick={() => onStatusChange('OPEN')} />
            )}
          </>
        ) : (
          issue.status !== 'CLOSED' && (
            <StatusButton label="Close" color="neutral" onClick={() => onStatusChange('CLOSED')} />
          )
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close ticket view"
          className="hidden lg:flex w-7 h-7 items-center justify-center hover:bg-surface-2 rounded-lg transition-all"
        >
          <X size={14} className="text-muted" />
        </button>
      </div>
    </div>

    {(issue.metadata?.linkedTheatreId || issue.metadata?.linkedMovieId) && (
      <div className="flex flex-wrap gap-1.5 mt-2.5 ml-11">
        {issue.metadata?.linkedTheatreId && (
          <MetadataTag
            color="accent-blue"
            label={
              typeof issue.metadata.linkedTheatreId === 'object' ? issue.metadata.linkedTheatreId.name : issue.metadata.linkedTheatreId
            }
          />
        )}
        {issue.metadata?.linkedMovieId && (
          <MetadataTag
            color="accent-pink"
            label={typeof issue.metadata.linkedMovieId === 'object' ? issue.metadata.linkedMovieId.title : issue.metadata.linkedMovieId}
          />
        )}
      </div>
    )}
  </div>
);

interface StatusButtonProps {
  label: string;
  color: 'green' | 'red' | 'blue' | 'neutral';
  onClick: () => void | Promise<unknown>;
}

const StatusButton: React.FC<StatusButtonProps> = ({ label, color, onClick }) => {
  const [pending, setPending] = React.useState(false);
  const styles = {
    green: 'bg-green-500/10 text-green-400 border-green-500/20 hover:bg-green-500/20',
    red: 'bg-red-500/10 text-red-400 border-red-500/20 hover:bg-red-500/20',
    blue: 'bg-accent-blue/10 text-accent-blue border-accent-blue/20 hover:bg-accent-blue/20',
    neutral: 'bg-surface text-ink border-line hover:bg-surface-2',
  };
  const handle = async () => {
    if (pending) return;
    setPending(true);
    try { await onClick(); } finally { setPending(false); }
  };
  return (
    <button
      type="button"
      onClick={handle}
      disabled={pending}
      aria-busy={pending}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-ui text-xs font-medium transition-all disabled:opacity-60 disabled:cursor-wait ${styles[color]}`}
    >
      {pending && <Loader2 size={12} className="animate-spin" />}
      {label}
    </button>
  );
};

const MetadataTag: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <div className={`px-2 py-0.5 bg-${color}/5 border border-${color}/10 rounded-md flex items-center gap-1.5`}>
    <div className={`w-1 h-1 rounded-full bg-${color} animate-pulse`} />
    <span className={`text-xs font-medium text-${color}`}>{label}</span>
  </div>
);
