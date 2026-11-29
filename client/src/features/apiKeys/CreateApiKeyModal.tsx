import React, { memo, useState } from 'react';
import type { ApiKeyCategory } from '../../services/api/apiKeys.api.js';
import { CATEGORY_LABELS } from './utils/maskKeyId.js';
import { Button, Field, Input, Modal, Notice, SegmentedControl } from '../../components/ui/index.js';

interface CreateApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (body: { name: string; category: ApiKeyCategory }) => Promise<void>;
}

const CATEGORIES: ApiKeyCategory[] = ['chat', 'code-share', 'code-share-v2', 'auth'];

/**
 * Create form. On successful create, the parent hook exposes the freshly
 * minted secret via `lastCreated`; this modal hands off and the parent
 * renders the `RevealSecretModal` immediately after.
 */
export const CreateApiKeyModal = memo(({ open, onClose, onCreate }: CreateApiKeyModalProps) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ApiKeyCategory>('chat');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset on open
  React.useEffect(() => {
    if (!open) return;
    setName('');
    setCategory('chat');
    setError(null);
  }, [open]);

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the key a short descriptive name.');
      return;
    }
    if (trimmed.length > 80) {
      setError('Key name must be 80 characters or fewer.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ name: trimmed, category });
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to create key');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New API key"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={submitting} onClick={() => void handleSubmit()}>Create key</Button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void handleSubmit(); }}>
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Slack notifier" />
        </Field>
        <Field label="Category">
          <SegmentedControl<ApiKeyCategory>
            label="Category"
            size="sm"
            value={category}
            onChange={setCategory}
            options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
          />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
});

CreateApiKeyModal.displayName = 'CreateApiKeyModal';
