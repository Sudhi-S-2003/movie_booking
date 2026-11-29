import React, { useEffect, useState } from 'react';
import type { ChatDatePayload } from '../../types.js';
import { CharCounter, getCharState } from './CharCounter.js';
import { Button, Field, Input, Modal, Notice } from '../../../../../components/ui/index.js';
import { cn } from '../../../../../utils/cn.js';

const LABEL_MAX = 120;

interface ShareDateModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: ChatDatePayload) => Promise<void> | void;
}

/**
 * Share a single calendar date. `iso` is the native `<input type="date">`
 * value (YYYY-MM-DD), which matches the server's validation regex exactly
 * — no timezone shenanigans.
 */
export const ShareDateModal: React.FC<ShareDateModalProps> = ({ open, onClose, onSubmit }) => {
  const [iso, setIso] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) setErr(null);
  }, [open]);

  const submit = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      setErr('Pick a valid date');
      return;
    }
    if (label.length > 120) {
      setErr('Label must be ≤ 120 characters');
      return;
    }
    const payload: ChatDatePayload = { iso };
    if (label.trim()) payload.label = label.trim();
    setBusy(true);
    try {
      await onSubmit(payload);
      setIso('');
      setLabel('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share a date"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} loading={busy}>{busy ? 'Sending…' : 'Share'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Date">
          <Input type="date" value={iso} onChange={(e) => setIso(e.target.value)} autoFocus />
        </Field>

        <Field label="Label (optional)">
          <div className="relative">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={LABEL_MAX}
              className={cn('pr-14', getCharState(label, LABEL_MAX) === 'over' && 'border-rose-400/60')}
              placeholder="Move-out day"
            />
            <CharCounter value={label} max={LABEL_MAX} />
          </div>
        </Field>

        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Modal>
  );
};
