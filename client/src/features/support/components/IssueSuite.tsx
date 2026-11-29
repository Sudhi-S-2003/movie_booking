import React, { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { LifeBuoy, Plus, ArrowLeft } from "lucide-react";
import { MotionConfig } from "framer-motion";
import { useAuthStore } from "../../../store/authStore.js";

import { useIssues } from "./hooks/useIssues.js";
import { IssueFilterBar } from "./panels/IssueFilterBar.js";
import { useUnreadCounts } from "./hooks/useUnreadCounts.js";
import { IssueList } from "./panels/IssueList.js";
import { ChatPanel } from "./panels/ChatPanel.js";
import { NewTicketModal } from "./panels/NewTicketModal.js";
import { Button } from "../../../components/ui/index.js";
import { ChatProvider } from "./context/ChatContext.js";
import type { Issue } from "./types.js";

interface IssueSuiteProps {
  contextMetadata?: any;
  adminMode?: boolean;
  title?: string;
  subtitle?: string;
}

export const IssueSuite: React.FC<IssueSuiteProps> = ({
  contextMetadata = {},
  adminMode = false,
  title,
  subtitle,
}) => {
  const { user } = useAuthStore();
  const { issueId } = useParams<{ issueId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [openedAnchor, setOpenedAnchor] = useState<string | null>(null);
  const issues = useIssues(adminMode);
  const unread = useUnreadCounts(!!user);

  const userRole: "User" | "TheatreOwner" | "Guest" = user
    ? "User"
    : "Guest";

  const getBasePath = useCallback(() => {
    if (issueId) return location.pathname.replace(`/${issueId}`, "");
    return location.pathname;
  }, [issueId, location.pathname]);

  useEffect(() => {
    if (!issueId) {
      setSelectedIssue(null);
      setOpenedAnchor(null);
      return;
    }
    const found = issues.issues.find((i) => i._id === issueId);
    if (found && found._id !== selectedIssue?._id) {
      const hasUnread = (unread.counts[found._id] ?? 0) > 0;
      const anchor = hasUnread ? unread.lastReadMap[found._id] ?? null : null;
      setOpenedAnchor(anchor);
      setSelectedIssue(found);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueId, issues.issues]);

  const handleSelect = useCallback(
    (issue: Issue) => {
      const hasUnread = (unread.counts[issue._id] ?? 0) > 0;
      const anchor = hasUnread ? unread.lastReadMap[issue._id] ?? null : null;
      setOpenedAnchor(anchor);
      setSelectedIssue(issue);
      unread.clearIssue(issue._id);
      navigate(`${getBasePath()}/${issue._id}`, { replace: true });
    },
    [navigate, getBasePath, unread]
  );

  const handleClose = useCallback(() => {
    setSelectedIssue(null);
    navigate(getBasePath(), { replace: true });
  }, [navigate, getBasePath]);

  // The thread header reads the same live row as the list (by id), so status
  // changes from refetches / socket-driven list updates show up immediately.
  const liveIssue = React.useMemo(() => {
    if (!selectedIssue) return null;
    const row = issues.issues.find((i) => i._id === selectedIssue._id);
    return row ? { ...selectedIssue, ...row } : selectedIssue;
  }, [selectedIssue, issues.issues]);

  const hasChat = !!selectedIssue;

  return (
    <MotionConfig reducedMotion="user">
    <div className="grid flex-1 min-h-0 grid-rows-[1fr] overflow-hidden bg-background lg:grid-cols-[340px_1fr] xl:grid-cols-[380px_1fr]">
      {/* List pane */}
      <aside className={`min-h-0 min-w-0 flex-col overflow-hidden border-r border-line bg-surface-2 ${hasChat ? "hidden lg:flex" : "flex"}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-3 py-3 sm:px-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 truncate text-base font-semibold text-ink">
              <LifeBuoy size={17} className="shrink-0 text-primary" />
              {title ?? (adminMode ? "Support tickets" : "Your tickets")}
            </h1>
            <p className="mt-0.5 truncate text-xs text-muted">
              {subtitle ?? (adminMode ? "All tickets across the platform" : "Track and reply to your support requests")}
            </p>
          </div>
          <Button size="sm" onClick={() => setShowForm(true)} className="shrink-0" aria-label="New ticket">
            <Plus size={14} /> <span className="hidden sm:inline">New</span>
          </Button>
        </div>
        <IssueFilterBar
          filters={issues.filters}
          onChange={issues.setFilters}
          total={issues.total}
          shown={issues.issues.length}
          loading={issues.loading}
        />
        <IssueList
          filtered={issues.filters.status !== "all" || !!issues.filters.priority || !!issues.filters.q.trim()}
          issues={issues.issues}
          loading={issues.loading}
          hasMoreIssues={issues.hasMoreIssues}
          issuesPage={issues.issuesPage}
          selectedIssueId={selectedIssue?._id}
          unreadCounts={unread.counts}
          onSelect={handleSelect}
          onLoadMore={issues.fetchIssues}
        />
      </aside>

      {/* Thread pane */}
      <section className={`relative min-h-0 min-w-0 flex-col overflow-hidden ${hasChat ? "flex" : "hidden lg:flex"}`}>
        {selectedIssue ? (
          <>
            <button
              onClick={handleClose}
              className="absolute left-2 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-ui text-muted hover:bg-ink/10 hover:text-ink lg:hidden"
              aria-label="Back to tickets"
            >
              <ArrowLeft size={16} />
            </button>
            <ChatProvider
              issue={liveIssue ?? selectedIssue}
              adminMode={adminMode}
              anchorMessageId={openedAnchor}
              onRefreshIssues={() => {
                issues.fetchIssues(1, false);
                unread.refresh();
              }}
              onClose={handleClose}
              onIssueUpdate={(patch) =>
                {
                  setSelectedIssue((prev) => (prev ? { ...prev, ...patch } : null));
                  issues.setIssues((list) => list.map((i) => (i._id === selectedIssue._id ? { ...i, ...patch } : i)));
                }
              }
            >
              <ChatPanel />
            </ChatProvider>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-ui bg-surface-2 text-muted/60">
              <LifeBuoy size={22} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-ink">No ticket selected</p>
              <p className="text-xs text-muted">Pick a ticket from the list, or open a new one.</p>
            </div>
          </div>
        )}
      </section>

      <NewTicketModal
        show={showForm}
        onClose={() => setShowForm(false)}
        onCreated={() => issues.fetchIssues(1, false)}
        user={user}
        userRole={userRole}
        contextMetadata={contextMetadata}
      />
    </div>
    </MotionConfig>
  );
};
