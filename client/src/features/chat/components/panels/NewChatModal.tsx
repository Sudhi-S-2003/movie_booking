import { memo, useState, useCallback, useEffect } from 'react';
import { X, MessageCircle, Users, Check, Bot } from 'lucide-react';
import { ChatWithBotModal, useAvailableBots } from './HeaderModals.js';
import { ChatAvatar } from '../ui/ChatAvatar.js';
import { useChat } from '../context/ChatContext.js';
import type { SearchedUser } from '../types.js';
import { CharCounter, getCharState } from './composerAttachments/CharCounter.js';
import { useUserSearch } from '../../members/hooks/useUserSearch.js';
import { Button, EmptyState, Modal, SearchInput, Spinner, fieldClass } from '../../../../components/ui/index.js';
import { cn } from '../../../../utils/cn.js';

// UI caps. publicName is the server slug (3–32 via publicName.util.ts);
// group title has no server cap — 60 is UI-side only.
const TITLE_MAX = 60,
  TITLE_MIN = 1,
  PUBLIC_NAME_MAX = 32,
  PUBLIC_NAME_MIN = 3;
const overClass = (v: string, max: number, min = 0): string | false =>
  getCharState(v, max, min) === 'over' && 'border-rose-400/60';

interface NewChatModalProps {
  show: boolean;
  onClose: () => void;
}

export const NewChatModal = memo(({ show, onClose }: NewChatModalProps) => {
  const { createDirectChat, createGroupChat, selectConversation } = useChat();
  // Debounced (300ms) server search; stale responses are discarded.
  const { query, results, searching, setQuery, reset } = useUserSearch({ limit: 15 });

  const [mode, setMode] = useState<'search' | 'group'>('search');
  const [botPicker, setBotPicker] = useState(false);
  const bots = useAvailableBots(show);
  const [selected, setSelected] = useState<SearchedUser[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupPublicName, setGroupPublic] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Reset modal state on open
  useEffect(() => {
    if (!show) return;
    reset();
    setSelected([]);
    setGroupTitle('');
    setGroupPublic('');
    setCreateError(null);
    setMode('search');
  }, [show, reset]);

  const handleSelectUser = useCallback(
    async (user: SearchedUser) => {
      if (mode === 'group') {
        setSelected((prev) => (prev.some((u) => u._id === user._id) ? prev.filter((u) => u._id !== user._id) : [...prev, user]));
        return;
      }

      // Direct chat — create and open
      const conv = await createDirectChat(user._id);
      if (conv) {
        selectConversation(conv);
        onClose();
      }
    },
    [mode, createDirectChat, selectConversation, onClose],
  );

  const handleCreateGroup = useCallback(async () => {
    if (selected.length < 1 || creating) return;

    // publicName is mandatory server-side. Pre-flight so users get a clearer message than a generic 400.
    const trimmedSlug = groupPublicName.trim();
    if (!trimmedSlug) {
      setCreateError('Public name is required — pick something like "movie-buffs".');
      return;
    }
    if (trimmedSlug.length < 3) {
      setCreateError('Public name must be at least 3 characters.');
      return;
    }

    setCreating(true);
    setCreateError(null);
    const conv = await createGroupChat(
      selected.map((u) => u._id),
      groupTitle.trim() || 'Group Chat',
      trimmedSlug,
    );
    setCreating(false);
    if (conv) {
      selectConversation(conv);
      onClose();
    } else {
      setCreateError('Please refresh and try again.');
    }
  }, [selected, groupTitle, groupPublicName, creating, createGroupChat, selectConversation, onClose]);

  const footer =
    mode === 'group' && selected.length > 0 ? (
      <Button block loading={creating} onClick={() => void handleCreateGroup()}>
        {creating ? 'Creating…' : `Create group (${selected.length} member${selected.length === 1 ? '' : 's'})`}
      </Button>
    ) : undefined;

  return (
    <Modal open={show} onClose={onClose} title={mode === 'group' ? 'New group' : 'New message'} footer={footer}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={mode === 'group' ? 'primary' : 'secondary'}
            onClick={() => setMode((m) => (m === 'search' ? 'group' : 'search'))}
            aria-pressed={mode === 'group'}
          >
            <Users size={14} />
            {mode === 'group' ? 'Creating a group' : 'Create a group instead'}
          </Button>
          {!!bots && bots > 0 && mode === 'search' && (
            <Button size="sm" variant="secondary" onClick={() => setBotPicker(true)}>
              <Bot size={14} /> Chat with a bot
            </Button>
          )}
        </div>
        {botPicker && <ChatWithBotModal open onClose={() => { setBotPicker(false); onClose(); }} />}

        {/* Group title + public name */}
        {mode === 'group' && (
          <div className="space-y-2">
            <div className="relative">
              <input
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                maxLength={TITLE_MAX}
                placeholder="Group name"
                aria-label="Group name"
                className={cn(fieldClass, 'pr-14', overClass(groupTitle, TITLE_MAX, TITLE_MIN))}
              />
              <CharCounter value={groupTitle} max={TITLE_MAX} min={TITLE_MIN} />
            </div>
            <div
              className={cn(
                'relative flex items-center rounded-ui border border-line bg-background/60 transition-colors focus-within:border-primary',
                overClass(groupPublicName, PUBLIC_NAME_MAX, PUBLIC_NAME_MIN),
              )}
            >
              <span className="select-none pl-3 pr-1 font-mono text-xs text-muted">/chat/g/</span>
              <input
                value={groupPublicName}
                // Live-normalize to the server's slug rules so users see what they'll get.
                onChange={(e) => setGroupPublic(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                maxLength={PUBLIC_NAME_MAX}
                placeholder="public-name"
                aria-label="Public name"
                required
                className="flex-1 bg-transparent py-2.5 pr-14 text-sm text-ink outline-none placeholder:text-muted/70"
              />
              <CharCounter value={groupPublicName} max={PUBLIC_NAME_MAX} min={PUBLIC_NAME_MIN} />
            </div>
            <p className="text-xs text-muted">
              Required. A permanent link at <code>/chat/g/your-name</code> that must be unique across all groups.
            </p>
            {createError && <p className="text-xs font-medium text-rose-400">{createError}</p>}
          </div>
        )}

        {/* Selected users (group mode) */}
        {mode === 'group' && selected.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selected.map((u) => (
              <button
                type="button"
                key={u._id}
                onClick={() => setSelected((prev) => prev.filter((s) => s._id !== u._id))}
                aria-label={`Remove ${u.name}`}
                className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/15 px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/25"
              >
                {u.name}
                <X size={12} />
              </button>
            ))}
          </div>
        )}

        <SearchInput value={query} onChange={setQuery} placeholder="Search people by name or username…" autoFocus />

        {/* Results */}
        <div className="-mx-2">
          {searching && <Spinner label="Searching…" className="py-6" />}

          {!searching && results.length === 0 && query.trim() && (
            <EmptyState className="py-8" title="No people found" description="Try a different name or username." />
          )}

          {!searching &&
            results.map((user) => {
              const isSelected = selected.some((s) => s._id === user._id);
              return (
                <button
                  type="button"
                  key={user._id}
                  onClick={() => void handleSelectUser(user)}
                  aria-pressed={mode === 'group' ? isSelected : undefined}
                  className={cn('flex w-full items-center gap-3 rounded-ui px-2 py-2.5 text-left transition-colors hover:bg-ink/5', isSelected && 'bg-primary/10')}
                >
                  <ChatAvatar participant={{ ...user, username: user.username }} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{user.name}</p>
                    <p className="truncate text-xs text-muted">@{user.username}</p>
                  </div>
                  {mode === 'search' && <MessageCircle size={16} className="shrink-0 text-muted" />}
                  {mode === 'group' && (
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-md border-2 transition-colors',
                        isSelected ? 'border-primary bg-primary text-primary-fg' : 'border-line',
                      )}
                    >
                      {isSelected && <Check size={12} strokeWidth={3} />}
                    </span>
                  )}
                </button>
              );
            })}
        </div>
      </div>
    </Modal>
  );
});

NewChatModal.displayName = 'NewChatModal';
