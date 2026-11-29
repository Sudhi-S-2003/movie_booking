import { memo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { ApiKeyRecord } from '../../services/api/apiKeys.api.js';
import { Button, IconButton, Modal, Notice } from '../../components/ui/index.js';

interface RevealSecretModalProps {
  /** `null` closes the modal; non-null opens it with the fresh credentials. */
  created: { key: ApiKeyRecord; secret: string } | null;
  onClose: () => void;
}

/**
 * One-time reveal of a freshly minted API secret. The backend never stores
 * the raw secret — if the user loses it, they must create a new key.
 */
export const RevealSecretModal = memo(({ created, onClose }: RevealSecretModalProps) => {
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const copy = async (value: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
      setter(true);
      setTimeout(() => setter(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const download = () => {
    if (!created) return;
    const content = `# API Credentials for ${created.key.name}\nAPI_KEY_ID=${created.key.keyId}\nAPI_KEY_SECRET=${created.secret}\n`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `api_key_${created.key.name.toLowerCase().replace(/\s+/g, '_')}.env`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={!!created}
      onClose={onClose}
      title="Your new API key"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={download}><Download className="h-4 w-4" aria-hidden /> Download .env</Button>
          <Button onClick={onClose}>I've saved the secret</Button>
        </>
      }
    >
      {created && (
        <div className="space-y-4">
          <Notice tone="warning">Copy your secret now — it won't be shown again. If you lose it, revoke this key and create a new one.</Notice>
          <SecretField label="Key ID" value={created.key.keyId} copied={copiedKey} onCopy={() => void copy(created.key.keyId, setCopiedKey)} />
          <SecretField label="Secret" value={created.secret} copied={copiedSecret} onCopy={() => void copy(created.secret, setCopiedSecret)} />
        </div>
      )}
    </Modal>
  );
});

RevealSecretModal.displayName = 'RevealSecretModal';

const SecretField = ({ label, value, copied, onCopy }: { label: string; value: string; copied: boolean; onCopy: () => void }) => (
  <div>
    <p className="mb-1.5 text-sm font-medium text-ink">{label}</p>
    <div className="flex items-center gap-2 rounded-ui border border-line bg-surface-2 p-2 pl-3">
      <code className="flex-1 break-all font-mono text-xs text-ink">{value}</code>
      <IconButton label={copied ? `${label} copied` : `Copy ${label}`} size="sm" onClick={onCopy}>
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      </IconButton>
    </div>
  </div>
);
