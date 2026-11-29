import { memo, useCallback, useState } from 'react';
import { Copy, Check, Globe, Trash2 } from 'lucide-react';
import { chatApi } from '../../../services/api/chat.api.js';
import { ApiError } from '../../../services/api/http.js';
import { buildPublicChatUrl } from './utils/inviteUrl.js';
import { Button, Field, Input, Notice } from '../../../components/ui/index.js';

interface PublicNameFormProps {
  conversationId: string;
  initialValue:   string | null;
  onChange?:      (publicName: string | null) => void;
}

/**
 * Inline form that lets the group owner set / update / clear the
 * conversation's public name (slug). On success the absolute social URL
 * is shown with a copy-to-clipboard affordance.
 */
export const PublicNameForm = memo(({
  conversationId,
  initialValue,
  onChange,
}: PublicNameFormProps) => {
  const [value,     setValue]     = useState(initialValue ?? '');
  const [saved,     setSaved]     = useState(initialValue);
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState<string | null>(null);
  const [copied,    setCopied]    = useState(false);

  const dirty = value.trim() !== (saved ?? '');

  const persist = useCallback(async (next: string | null) => {
    setSaving(true);
    setError(null);
    try {
      const res = await chatApi.setPublicName(conversationId, next);
      setSaved(res.conversation.publicName ?? null);
      setValue(res.conversation.publicName ?? '');
      onChange?.(res.conversation.publicName ?? null);
    } catch (e: unknown) {
      setError(e instanceof ApiError ? e.message : 'Failed to save public name');
    } finally {
      setSaving(false);
    }
  }, [conversationId, onChange]);

  const handleCopy = useCallback(async () => {
    if (!saved) return;
    try {
      await navigator.clipboard.writeText(buildPublicChatUrl(saved));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — ignore */
    }
  }, [saved]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-base font-semibold text-ink">
        <Globe className="h-4 w-4 text-muted" aria-hidden /> Public name
      </div>

      <Field label="Public link name" hint="Lowercase letters, numbers and dashes. Leave empty to keep the group private.">
        <div className="flex gap-2">
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value.toLowerCase())}
            placeholder="e.g. movie-buffs"
            className="flex-1"
          />
          <Button onClick={() => void persist(value.trim() || null)} disabled={saving || !dirty} loading={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          {saved && (
            <Button
              variant="secondary"
              onClick={() => void persist(null)}
              disabled={saving}
              title="Clear public name"
              aria-label="Clear public name"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </Field>

      {error && <Notice tone="error">{error}</Notice>}

      {saved && !dirty && (
        <div className="flex items-center gap-2 rounded-ui border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
          <code className="flex-1 truncate font-mono text-xs text-emerald-300">
            {buildPublicChatUrl(saved)}
          </code>
          <Button size="sm" variant="ghost" onClick={() => void handleCopy()} title="Copy link" aria-label="Copy public link">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
      )}
    </div>
  );
});

PublicNameForm.displayName = 'PublicNameForm';
