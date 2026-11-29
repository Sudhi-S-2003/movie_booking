import { memo } from "react";
import { Flag, X } from "lucide-react";
import { Dropdown, SearchInput } from "../../../../components/ui/index.js";
import { cn } from "../../../../utils/cn.js";
import type { IssueFilters, IssuePriorityFilter, IssueStatusFilter } from "../hooks/useIssues.js";
import { DEFAULT_ISSUE_FILTERS } from "../hooks/useIssues.js";

const STATUS_TABS: { value: IssueStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "CLOSED", label: "Closed" },
];

const PRIORITY_OPTIONS: { value: IssuePriorityFilter; label: string }[] = [
  { value: "", label: "Any priority" },
  { value: "CRITICAL", label: "Critical" },
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
];

/** Search + status tabs + priority picker for the ticket list. */
export const IssueFilterBar = memo(({ filters, onChange, total, shown, loading }: {
  filters: IssueFilters;
  onChange: (patch: Partial<IssueFilters>) => void;
  total: number;
  shown: number;
  loading: boolean;
}) => {
  const filtered = filters.status !== DEFAULT_ISSUE_FILTERS.status || !!filters.priority || !!filters.q.trim();
  return (
    <div className="shrink-0 space-y-2 border-b border-line px-3 py-2.5">
      <div className="flex gap-2">
        <SearchInput
          value={filters.q}
          onChange={(q) => onChange({ q })}
          placeholder="Search title or ticket id…"
          label="Search tickets"
          className="min-w-0 flex-1"
        />
        <Dropdown
          value={filters.priority}
          options={PRIORITY_OPTIONS}
          onChange={(priority) => onChange({ priority })}
          label="Priority"
          size="sm"
          leadingIcon={<Flag size={13} />}
          className="w-36 shrink-0"
        />
      </div>

      {/* Scrolls sideways on narrow panes instead of wrapping into rows. */}
      <div role="tablist" aria-label="Ticket status" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 no-scrollbar">
        {STATUS_TABS.map((t) => {
          const active = filters.status === t.value;
          return (
            <button
              key={t.value}
              role="tab"
              aria-selected={active}
              onClick={() => onChange({ status: t.value })}
              className={cn(
                "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                active ? "bg-primary text-white" : "bg-surface-2 text-muted hover:text-ink",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted">
        <span aria-live="polite">
          {loading && shown === 0 ? "Loading…" : `Showing ${shown} of ${total} ticket${total === 1 ? "" : "s"}`}
        </span>
        {filtered && (
          <button onClick={() => onChange(DEFAULT_ISSUE_FILTERS)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <X size={11} /> Clear filters
          </button>
        )}
      </div>
    </div>
  );
});
IssueFilterBar.displayName = "IssueFilterBar";
