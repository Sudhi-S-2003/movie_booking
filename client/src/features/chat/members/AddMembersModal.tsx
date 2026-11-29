import { toast } from '../../../utils/toast.js';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { ChatAvatar } from '../components/ui/ChatAvatar.js';
import { chatApi } from '../../../services/api/chat.api.js';
import { fetchAllMemberIds } from './utils/fetchAllMemberIds.js';
import { useUserSearch } from './hooks/useUserSearch.js';
import { MembersPagination } from './MembersPagination.js';
import type { SearchedUser } from '../components/types.js';
import { Button, EmptyState, Modal, Notice, SearchInput, Spinner } from '../../../components/ui/index.js';
import { cn } from '../../../utils/cn.js';

export interface AddMembersModalProps {
  open: boolean;
  conversationId: string;
  onClose: () => void;
  /** Fired after a successful add — the parent should refetch its list. */
  onAdded: () => void | Promise<void>;
}

/**
 * Modal for adding members to a group conversation.
 *
 * Prevents duplicate adds with two layers of defence:
 *   1. On open, walks every page of `/members` to build a Set of current
 *      member ids, then hides those ids from the search results.
 *   2. On submit, re-filters the selected list against that Set and also
 *      dedupes the ids array itself before calling the API.
 *
 * The backend (`syncParticipants`) is idempotent, so even if the client
 * guard is defeated the database state stays consistent.
 */
export const AddMembersModal = memo(({ open, conversationId, onClose, onAdded }: AddMembersModalProps) => {
  // Debounced (300ms) paginated server search; stale responses are discarded.
  const {
    query,
    results,
    searching,
    page: searchPage,
    totalPages: searchTotalPages,
    total: searchTotal,
    setQuery,
    goToPage: goToSearchPage,
    reset: resetSearch,
  } = useUserSearch({ limit: 10 });

  const [selected, setSelected] = useState<SearchedUser[]>([]);
  const [existingIds, setExistingIds] = useState<Set<string>>(new Set());
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Reset + load the full member id set whenever the modal opens.
  useEffect(() => {
    if (!open || !conversationId) return;

    setSelected([]);
    setSubmitError(null);
    setExistingIds(new Set());
    setLoadingExisting(true);
    resetSearch();

    let cancelled = false;

    (async () => {
      try {
        const ids = await fetchAllMemberIds(conversationId);
        if (!cancelled) setExistingIds(ids);
      } catch {
        // Best-effort. Backend idempotency and selection dedupe cover us.
      } finally {
        if (!cancelled) setLoadingExisting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, conversationId, resetSearch]);

  const toggleSelect = useCallback(
    (u: SearchedUser) => {
      if (existingIds.has(u._id)) return; // defence in depth
      setSelected((prev) => (prev.some((s) => s._id === u._id) ? prev.filter((s) => s._id !== u._id) : [...prev, u]));
    },
    [existingIds],
  );

  const handleSubmit = useCallback(async () => {
    if (selected.length === 0 || submitting) return;

    const unique = Array.from(new Set(selected.map((u) => u._id).filter((id) => !existingIds.has(id))));
    if (unique.length === 0) {
      setSubmitError('All selected users are already members.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await chatApi.addParticipants(conversationId, unique);
      toast.success(unique.length === 1 ? 'Member added' : `${unique.length} members added`);
      await onAdded();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to add members';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }, [selected, submitting, existingIds, conversationId, onAdded]);

  const visibleResults = useMemo(() => results.filter((u) => !existingIds.has(u._id)), [results, existingIds]);
  const alreadyMemberCount = results.length - visibleResults.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add members"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            onClick={() => void handleSubmit()}
            loading={submitting}
            disabled={selected.length === 0 || submitting || loadingExisting}
          >
            {submitting
              ? 'Adding…'
              : selected.length > 0
                ? `Add ${selected.length} member${selected.length > 1 ? 's' : ''}`
                : 'Select members'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Selected chips */}
        {selected.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selected.map((u) => (
              <button
                type="button"
                key={u._id}
                onClick={() => toggleSelect(u)}
                aria-label={`Remove ${u.name}`}
                className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/15 px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/25"
              >
                {u.name}
                <X size={12} />
              </button>
            ))}
          </div>
        )}

        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={loadingExisting ? 'Loading current members…' : 'Search people by name or username…'}
          label="Search people"
          disabled={loadingExisting}
          autoFocus
        />

        {/* Results */}
        <div className="-mx-2">
          {searching && <Spinner label="Searching…" className="py-6" />}

          {!searching && query.trim() && visibleResults.length === 0 && (
            <EmptyState
              className="py-8"
              title="No one available to add"
              description={alreadyMemberCount > 0 ? `${alreadyMemberCount} already in this group` : undefined}
            />
          )}

          {!searching &&
            visibleResults.map((u) => {
              const isSelected = selected.some((s) => s._id === u._id);
              return (
                <button
                  type="button"
                  key={u._id}
                  onClick={() => toggleSelect(u)}
                  aria-pressed={isSelected}
                  className={cn('flex w-full items-center gap-3 rounded-ui px-2 py-2.5 text-left transition-colors hover:bg-ink/5', isSelected && 'bg-primary/10')}
                >
                  <ChatAvatar participant={u} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{u.name}</p>
                    <p className="truncate text-xs text-muted">@{u.username}</p>
                  </div>
                  <span
                    className={cn(
                      'flex h-5 w-5 items-center justify-center rounded-md border-2 transition-colors',
                      isSelected ? 'border-primary bg-primary text-primary-fg' : 'border-line',
                    )}
                  >
                    {isSelected && <Check size={12} strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
        </div>

        {/* Search pagination */}
        {query.trim() && searchTotalPages > 1 && (
          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <p className="text-xs text-muted">
              {searchTotal} match{searchTotal === 1 ? '' : 'es'}
              {alreadyMemberCount > 0 && <span> · {alreadyMemberCount} already in</span>}
            </p>
            <MembersPagination
              page={searchPage}
              totalPages={searchTotalPages}
              disabled={searching}
              onChange={goToSearchPage}
              size="sm"
            />
          </div>
        )}

        {submitError && <Notice tone="error">{submitError}</Notice>}
      </div>
    </Modal>
  );
});

AddMembersModal.displayName = 'AddMembersModal';
