import { memo, useCallback, useEffect, useState } from 'react';
import { CheckCheck, Clock3, RotateCw } from 'lucide-react';
import { Avatar, Button, Drawer } from '../../../../components/ui/index.js';
import { chatApi, type MessageInfoResponse } from '../../../../services/api/chat.api.js';
import type { ChatMessage } from '../types.js';

const PAGE = 20;
const rel = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const relTime = (iso: string) => {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(diff);
  if (a < 60) return rel.format(Math.round(diff), 'second');
  if (a < 3600) return rel.format(Math.round(diff / 60), 'minute');
  if (a < 86400) return rel.format(Math.round(diff / 3600), 'hour');
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toLowerCase();
};

/**
 * "Message info" for one of your own messages: who has read it and who
 * hasn't (cursor-paged). Direct chats collapse to "Seen at … / Not seen yet".
 * Refetches when the message's receipt state changes (receipts_update).
 */
export const MessageInfoDrawer = memo(({ msg, isGroup, open, onClose }: { msg: ChatMessage; isGroup: boolean; open: boolean; onClose: () => void }) => {
  const [info, setInfo] = useState<MessageInfoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState<null | 'readers' | 'notRead'>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setInfo(await chatApi.getMessageInfo(msg.conversationId, msg._id, { limit: PAGE }));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not load message info');
    } finally {
      setLoading(false);
    }
  }, [msg.conversationId, msg._id]);

  useEffect(() => { if (open) void load(); }, [open, load, msg.readCount, msg.deliveryStatus]);

  const loadMore = async (which: 'readers' | 'notRead') => {
    if (!info || more) return;
    setMore(which);
    try {
      const cursor = which === 'readers' ? info.readersNextCursor : info.notReadNextCursor;
      const next = await chatApi.getMessageInfo(msg.conversationId, msg._id, {
        limit: PAGE,
        ...(which === 'readers' ? { readersAfter: cursor ?? '' } : { notReadAfter: cursor ?? '' }),
      });
      setInfo((cur) => cur && (which === 'readers'
        ? { ...cur, readers: [...cur.readers, ...next.readers], readersNextCursor: next.readersNextCursor }
        : { ...cur, notRead: [...cur.notRead, ...next.notRead], notReadNextCursor: next.notReadNextCursor }));
    } catch {
      /* keep what we have; the button stays for retry */
    } finally {
      setMore(null);
    }
  };

  const preview = msg.text?.trim() || (msg.contentType === 'image' ? 'Photo' : msg.contentType);
  const notReadCount = info ? Math.max(0, info.totalRecipients - info.readCount) : 0;

  return (
    <Drawer open={open} onClose={onClose} title="Message info" width="sm">
      <div className="space-y-5">
        <div className="ml-auto w-fit max-w-full rounded-[18px] rounded-tr-[6px] bg-primary px-3 py-1.5 text-[15px] leading-snug text-white break-words [overflow-wrap:anywhere]">
          <span className="line-clamp-4">{preview}</span>
          <span className="mt-0.5 block text-right text-[11px] text-white/75">
            {new Date(msg.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toLowerCase()}
          </span>
        </div>

        {loading && !info && (
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="h-8 w-8 animate-pulse rounded-full bg-surface-2" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
                  <div className="h-2.5 w-1/4 animate-pulse rounded bg-surface-2" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-ui border border-line p-4 text-center">
            <p className="text-sm text-muted">{error}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => void load()}><RotateCw size={13} /> Retry</Button>
          </div>
        )}

        {info && !isGroup && (
          <div className="flex items-center gap-2 rounded-ui border border-line px-3 py-2.5 text-sm">
            {info.readers[0] ? (
              <><CheckCheck size={16} className="text-sky-500" /> Seen {relTime(info.readers[0].readAt)}</>
            ) : (
              <><Clock3 size={15} className="text-muted" /> Not seen yet</>
            )}
          </div>
        )}

        {info && isGroup && (
          <>
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <CheckCheck size={14} className="text-sky-500" /> Read by · {info.readCount}
              </h3>
              {info.readers.length === 0 ? <p className="text-sm text-muted">Nobody yet.</p> : (
                <ul className="space-y-2">
                  {info.readers.map((r) => (
                    <li key={r.userId} className="flex items-center gap-3">
                      <Avatar name={r.name} src={r.avatar} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{r.name}</span>
                      <span className="shrink-0 text-xs text-muted">{relTime(r.readAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {info.readersNextCursor && (
                <Button size="sm" variant="ghost" className="mt-2" loading={more === 'readers'} onClick={() => void loadMore('readers')}>Load more</Button>
              )}
            </section>
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                <Clock3 size={13} /> Not read yet · {notReadCount}
              </h3>
              {info.notRead.length === 0 ? <p className="text-sm text-muted">Everyone has read it.</p> : (
                <ul className="space-y-2">
                  {info.notRead.map((r) => (
                    <li key={r.userId} className="flex items-center gap-3">
                      <Avatar name={r.name} src={r.avatar} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{r.name}</span>
                    </li>
                  ))}
                </ul>
              )}
              {info.notReadNextCursor && (
                <Button size="sm" variant="ghost" className="mt-2" loading={more === 'notRead'} onClick={() => void loadMore('notRead')}>Load more</Button>
              )}
            </section>
          </>
        )}
      </div>
    </Drawer>
  );
});

MessageInfoDrawer.displayName = 'MessageInfoDrawer';
