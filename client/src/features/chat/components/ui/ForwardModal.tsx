import { memo, useDeferredValue, useMemo, useState } from 'react';
import { Check, Forward, X } from 'lucide-react';
import { Button, Modal, SearchInput, Textarea } from '../../../../components/ui/index.js';
import { chatApi } from '../../../../services/api/chat.api.js';
import { toast } from '../../../../utils/toast.js';
import { useChat } from '../context/ChatContext.js';
import { ChatAvatar } from './ChatAvatar.js';
import type { ChatMessage, Conversation } from '../types.js';

const MAX_TARGETS = 5;

const nameOf = (c: Conversation) => c.title ?? (c.type === 'system' ? 'Notification' : 'Chat');

const previewOf = (m: ChatMessage): string => {
  switch (m.contentType) {
    case 'image': return m.text?.trim() || 'Photo';
    case 'file': return m.text?.trim() || 'File';
    case 'contact': return `Contact: ${m.contact?.name || m.contact?.phone || ''}`;
    case 'location': return `Location: ${m.location?.label || 'shared location'}`;
    case 'date': return `Date: ${m.date?.label || m.date?.iso || ''}`;
    case 'event': return `Event: ${m.event?.title || ''}`;
    default: return m.text || m.emoji || 'Message';
  }
};

/**
 * Forward a message to up to 5 of the user's conversations. Reads the
 * conversation list already loaded in ChatContext (read-only) and filters it
 * locally; the deferred query keeps typing smooth without per-keystroke work.
 */
export const ForwardModal = memo(({ msg, open, onClose }: { msg: ChatMessage; open: boolean; onClose: () => void }) => {
  const { conversations } = useChat();
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const candidates = useMemo(() => {
    const needle = deferredQ.trim().toLowerCase();
    return conversations
      .filter((c) => c.type !== 'system' && c.isActive !== false)
      .filter((c) => !needle || nameOf(c).toLowerCase().includes(needle));
  }, [conversations, deferredQ]);

  const byId = useMemo(() => new Map(conversations.map((c) => [c._id, c])), [conversations]);

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_TARGETS ? s : [...s, id]));

  const reset = () => { setQ(''); setSelected([]); setNote(''); };
  const close = () => { if (sending) return; reset(); onClose(); };

  const send = async () => {
    if (sending || selected.length === 0) return;
    setSending(true);
    try {
      const { results } = await chatApi.forwardMessage(msg._id, selected, note);
      const ok = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);
      if (failed.length === 0) {
        toast.success(`Forwarded to ${ok.length} chat${ok.length === 1 ? '' : 's'}`);
        reset();
        onClose();
      } else {
        const names = failed.map((r) => { const c = byId.get(r.conversationId); return c ? nameOf(c) : 'a chat'; }).join(', ');
        if (ok.length > 0) toast.info(`Forwarded to ${ok.length}; failed for ${names}`);
        else toast.error(`Could not forward to ${names}`);
        // Keep only the failed targets selected so the user can retry.
        setSelected(failed.map((r) => r.conversationId));
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not forward the message');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Forward message"
      dismissible={!sending}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={sending}>Cancel</Button>
          <Button onClick={() => void send()} loading={sending} disabled={selected.length === 0 || sending}>
            <Forward size={14} /> {sending ? 'Sending…' : selected.length > 1 ? `Send to ${selected.length}` : 'Send'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-ui border-l-[3px] border-primary/60 bg-surface-2 px-3 py-2">
          <p className="text-xs font-semibold text-muted">{msg.senderName}</p>
          <p className="line-clamp-3 text-sm text-ink break-words">{previewOf(msg)}</p>
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selected.map((id) => {
              const c = byId.get(id);
              return (
                <span key={id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-primary">
                  {c ? nameOf(c) : 'Chat'}
                  <button type="button" onClick={() => toggle(id)} aria-label="Remove" className="rounded-full p-0.5 hover:bg-primary/20">
                    <X size={11} />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <SearchInput value={q} onChange={setQ} placeholder="Search chats…" />

        <div className="custom-scrollbar max-h-64 overflow-y-auto rounded-ui border border-line" role="listbox" aria-multiselectable="true">
          {candidates.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted">No chats found</p>
          ) : (
            candidates.map((c) => {
              const checked = selected.includes(c._id);
              const disabled = !checked && selected.length >= MAX_TARGETS;
              return (
                <button
                  key={c._id}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  disabled={disabled}
                  onClick={() => toggle(c._id)}
                  className="flex w-full items-center gap-3 border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-surface-2 disabled:opacity-40"
                >
                  <ChatAvatar conversation={c} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{nameOf(c)}</span>
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${checked ? 'border-primary bg-primary text-white' : 'border-line'}`}>
                    {checked && <Check size={12} />}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <p className="text-xs text-muted">Up to {MAX_TARGETS} chats.</p>

        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)" className="min-h-16" maxLength={1000} />
      </div>
    </Modal>
  );
});

ForwardModal.displayName = 'ForwardModal';
