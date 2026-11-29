import React, { useEffect, useRef } from "react";
import { CheckCircle2 } from "lucide-react";
import { IssueListItem } from "./IssueListItem.js";
import type { Issue } from "../types.js";


interface IssueListProps {
  issues: Issue[];
  loading: boolean;
  hasMoreIssues: boolean;
  issuesPage: number;
  selectedIssueId?: string;
  unreadCounts: Record<string, number>;
  onSelect: (issue: Issue) => void;
  onLoadMore: (page: number) => void;
  /** A filter or search is active (changes the empty-state text). */
  filtered?: boolean;
}

export const IssueList: React.FC<IssueListProps> = ({
  issues,
  loading,
  hasMoreIssues,
  issuesPage,
  selectedIssueId,
  unreadCounts,
  onSelect,
  onLoadMore,
  filtered = false,
}) => {
  // Infinite scroll: fetch the next page when the "Load more" row is visible.
  const sentinel = useRef<HTMLButtonElement | null>(null);
  const loadRef = useRef(() => {});
  loadRef.current = () => { if (!loading && hasMoreIssues) onLoadMore(issuesPage + 1); };
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { if (entries[0]?.isIntersecting) loadRef.current(); }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMoreIssues, issues.length]);

  if (loading && issues.length === 0) {
    return (
      <div className="flex-1 overflow-hidden p-2 space-y-1">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-[68px] shrink-0 rounded-ui bg-surface animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (!loading && issues.length === 0) {
    return (
      <div className="flex-1 p-10 text-center flex flex-col items-center justify-center space-y-3">
        <CheckCircle2 size={32} className="mx-auto text-muted/50" />
        <p className="text-sm font-medium text-ink">{filtered ? "No matching tickets" : "No tickets yet"}</p>
        <p className="text-xs text-muted">
          {filtered ? "Try another status, priority or search." : "When you open a support ticket it will show up here."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 space-y-1">
      {issues.map((issue) => (
        <IssueListItem
          key={issue._id}
          issue={issue}
          selected={selectedIssueId === issue._id}
          unreadCount={unreadCounts[issue._id] ?? 0}
          onSelect={onSelect}
        />
      ))}

      {hasMoreIssues && (
        // Loads the next page automatically when it scrolls into view; the
        // button stays as a fallback (keyboard users, observer unsupported).
        <button
          ref={sentinel}
          onClick={() => onLoadMore(issuesPage + 1)}
          disabled={loading}
          className="w-full py-2.5 bg-surface border border-line rounded-ui text-sm font-medium text-ink hover:bg-surface-2 transition-all disabled:opacity-50 flex-shrink-0"
        >
          {loading ? "Loading more…" : "Load more tickets"}
        </button>
      )}
      <div className="h-2 flex-shrink-0" />
    </div>
  );
};
