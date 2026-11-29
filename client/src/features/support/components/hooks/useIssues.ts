import { useState, useEffect, useRef, useCallback } from "react";
import { supportApi } from "../../../../services/api/index.js";
import { ISSUES_PAGE_SIZE } from "../constants.js";
import type { Issue } from "../types.js";

/** Status groups shown as tabs; "active" = still needs work. */
export type IssueStatusFilter = "active" | "all" | "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
export type IssuePriorityFilter = "" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface IssueFilters {
  status: IssueStatusFilter;
  priority: IssuePriorityFilter;
  q: string;
}

export const DEFAULT_ISSUE_FILTERS: IssueFilters = { status: "all", priority: "", q: "" };

const statusParam = (s: IssueStatusFilter) =>
  s === "all" ? undefined : s === "active" ? "OPEN,IN_PROGRESS" : s;

export interface UseIssuesReturn {
  issues: Issue[];
  loading: boolean;
  issuesPage: number;
  hasMoreIssues: boolean;
  /** Matching tickets on the server (for "Showing x of y"). */
  total: number;
  filters: IssueFilters;
  setFilters: (patch: Partial<IssueFilters>) => void;
  fetchIssues: (page?: number, append?: boolean) => Promise<void>;
  setIssues: React.Dispatch<React.SetStateAction<Issue[]>>;
}

export function useIssues(adminMode: boolean): UseIssuesReturn {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [issuesPage, setIssuesPage] = useState(1);
  const [hasMoreIssues, setHasMoreIssues] = useState(false);
  const [total, setTotal] = useState(0);
  const [filters, setFiltersState] = useState<IssueFilters>(DEFAULT_ISSUE_FILTERS);
  const [debouncedQ, setDebouncedQ] = useState("");
  // Only the newest request may write state (fast filter clicks / typing).
  const reqId = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q.trim()), 300);
    return () => clearTimeout(t);
  }, [filters.q]);

  const fetchIssues = useCallback(async (page = 1, append = false) => {
    const id = ++reqId.current;
    const params = {
      page,
      limit: ISSUES_PAGE_SIZE,
      ...(statusParam(filters.status) ? { status: statusParam(filters.status)! } : {}),
      ...(filters.priority ? { priority: filters.priority } : {}),
      ...(debouncedQ ? { q: debouncedQ } : {}),
    };
    try {
      setLoading(true);
      const res = adminMode ? await supportApi.listAll(params) : await supportApi.listMine(params);
      if (id !== reqId.current) return;
      setIssues((prev) => {
        if (!append) return res.issues;
        // Live updates can reorder rows between pages: never show a ticket twice.
        const seen = new Set(prev.map((i) => i._id));
        return [...prev, ...res.issues.filter((i) => !seen.has(i._id))];
      });
      setHasMoreIssues(res.pagination.page < res.pagination.totalPages);
      setTotal(res.pagination.total);
      setIssuesPage(page);
    } catch (err) {
      if (id === reqId.current) console.error("[useIssues] fetchIssues error:", err);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [adminMode, filters.status, filters.priority, debouncedQ]);

  // Refetch page 1 whenever the mode or a filter changes.
  useEffect(() => { void fetchIssues(1, false); }, [fetchIssues]);

  const setFilters = useCallback((patch: Partial<IssueFilters>) => setFiltersState((f) => ({ ...f, ...patch })), []);

  return { issues, loading, issuesPage, hasMoreIssues, total, filters, setFilters, fetchIssues, setIssues };
}
