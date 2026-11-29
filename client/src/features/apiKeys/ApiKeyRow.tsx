import { memo, useState } from 'react';
import { Check, Copy, Download, ShieldOff, Trash2 } from 'lucide-react';
import { confirmDialog } from '../../utils/confirm.js';
import { Badge, IconButton } from '../../components/ui/index.js';
import type { ApiKeyRecord } from '../../services/api/apiKeys.api.js';
import { CATEGORY_LABELS, formatLastUsed, maskKeyId } from './utils/maskKeyId.js';

interface ApiKeyRowProps {
  apiKey: ApiKeyRecord;
  onRevoke: (id: string) => Promise<void>;
}

/** Single row in the keys list. Copy keyId + revoke. */
export const ApiKeyRow = memo(({ apiKey, onRevoke }: ApiKeyRowProps) => {
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const isRevoked = apiKey.revokedAt !== null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(apiKey.keyId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const handleDownload = () => {
    const content = `# API Key: ${apiKey.name}\n# Category: ${apiKey.category}\n# Created: ${apiKey.createdAt}\nAPI_KEY_ID=${apiKey.keyId}\n`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `api_key_${apiKey.name.toLowerCase().replace(/\s+/g, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleRevoke = async () => {
    if (revoking) return;
    if (!(await confirmDialog({
      title: `Revoke "${apiKey.name}"?`,
      message: 'Any clients using this key will stop working immediately.',
      tone: 'danger',
      confirmText: 'Revoke key',
    }))) return;
    setRevoking(true);
    try {
      await onRevoke(apiKey._id);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <li className={`flex flex-wrap items-center gap-3 px-5 py-4 transition-colors hover:bg-ink/[0.03] sm:flex-nowrap sm:gap-4 sm:px-6 ${isRevoked ? 'opacity-60' : ''}`}>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold text-ink">{apiKey.name}</span>
          <Badge value="category" label={CATEGORY_LABELS[apiKey.category] ?? apiKey.category} />
          {isRevoked && <Badge value="closed" label="Revoked" icon={<ShieldOff className="h-3 w-3" aria-hidden />} />}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <code className="font-mono">{maskKeyId(apiKey.keyId)}</code>
          <span aria-hidden>·</span>
          <span>{formatLastUsed(apiKey.lastUsedAt)}</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <IconButton variant="secondary" label={copied ? 'Key ID copied' : 'Copy key ID'} onClick={() => void handleCopy()}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        </IconButton>
        <IconButton variant="secondary" label="Download key details" onClick={handleDownload}>
          <Download className="h-4 w-4" aria-hidden />
        </IconButton>
        {!isRevoked && (
          <IconButton label="Revoke key" onClick={() => void handleRevoke()} disabled={revoking} className="text-rose-400 hover:bg-rose-500/10 hover:text-rose-300">
            <Trash2 className="h-4 w-4" aria-hidden />
          </IconButton>
        )}
      </div>
    </li>
  );
});

ApiKeyRow.displayName = 'ApiKeyRow';
