
import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import * as LucideIcons from 'lucide-react';
import { CheckCircle2, Loader2, Send } from 'lucide-react';
import { ReplyPreview } from '../ui/ReplyPreview.js';
import { getAvailablePlatforms, getSocialMeta } from '../../../../utils/social-resolver.js';
import { useChatContext } from '../context/ChatContext.js';
import { toast } from '../../../../utils/toast.js';
import { Menu } from '../../../../components/ui/index.js';

export interface ReplyComposerHandle {
  focus: () => void;
}

export const ReplyComposer = forwardRef<ReplyComposerHandle>((_props, ref) => {
  const { issue, replyingTo, setReplyingTo, sendReply } = useChatContext();

  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => textareaRef.current?.focus(),
  }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || sending) return;
    setSending(true);
    try {
      await sendReply(replyText);
      setReplyText('');
      if (textareaRef.current) textareaRef.current.style.height = '40px';
    } catch {
      toast.error("We couldn't send your reply. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const addSocialTag = (platform: string) => {
    const tag = `@${platform}:`;
    const el = textareaRef.current;
    if (!el) {
      setReplyText((prev) => prev + tag);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setReplyText(replyText.substring(0, start) + tag + replyText.substring(end));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    }, 0);
  };

  if (issue.status === 'CLOSED') {
    return (
      <div className="border-t border-line bg-surface p-3 flex-shrink-0">
        <div className="flex items-center justify-center py-2 gap-2">
          <CheckCircle2 size={12} className="text-muted/50" />
          <p className="text-xs text-muted">
            This ticket is closed
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="border-t border-line bg-surface p-3 flex-shrink-0">
      <form onSubmit={handleSubmit} className="space-y-2">
        {replyingTo && (
          <ReplyPreview
            senderName={replyingTo.senderName}
            text={replyingTo.text}
            onDismiss={() => setReplyingTo(null)}
          />
        )}

        <SocialTagBar onAdd={addSocialTag} />

        <div className="flex items-end gap-2">
          <div className="flex-1 relative">
            <textarea
              ref={textareaRef}
              rows={1}
              placeholder="Write a reply…"
              value={replyText}
              onChange={(e) => {
                setReplyText(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (replyText.trim()) void handleSubmit(e as unknown as React.FormEvent);
                }
              }}
              className="w-full bg-background/60 border border-line rounded-ui px-3.5 py-2.5 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors text-sm text-ink break-words placeholder:text-muted/60 resize-none leading-relaxed overflow-hidden custom-scrollbar"
              style={{ minHeight: 40 }}
            />
            <span className="absolute bottom-2.5 right-3 text-xs text-muted/50 font-medium pointer-events-none hidden sm:block">
              ↵ send · ⇧↵ newline
            </span>
          </div>
          <button
            type="submit"
            disabled={!replyText.trim() || sending}
            className="w-9 h-9 flex-shrink-0 bg-button text-button-fg rounded-ui flex items-center justify-center hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          </button>
        </div>
      </form>
    </div>
  );
});
ReplyComposer.displayName = 'ReplyComposer';

/**
 * Inserts a social-profile mention ("@github:", "@linkedin:" ...) at the
 * caret; the recipient sees it rendered as a labelled chip. A labelled
 * "Insert profile" menu replaces the old row of unlabelled icons.
 */
const SocialTagBar: React.FC<{ onAdd: (platform: string) => void }> = ({ onAdd }) => {
  const iconLib = LucideIcons as unknown as Record<string, React.ComponentType<{ size?: number; style?: React.CSSProperties; className?: string }>>;
  const items = getAvailablePlatforms().flatMap((p) => {
    const meta = getSocialMeta(`@${p}:user`);
    if (!meta) return [];
    const Icon = iconLib[meta.iconName] ?? LucideIcons.Ghost;
    return [{
      label: `${p.charAt(0).toUpperCase()}${p.slice(1)} profile`,
      icon: <Icon size={14} style={{ color: meta.color }} />,
      onSelect: () => onAdd(p),
    }];
  });
  if (items.length === 0) return null;
  return (
    <Menu
      label="Insert social profile"
      align="start"
      items={items}
      trigger={(t) => (
        <button
          type="button"
          {...t}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <LucideIcons.AtSign size={12} /> Insert profile link
        </button>
      )}
    />
  );
};
