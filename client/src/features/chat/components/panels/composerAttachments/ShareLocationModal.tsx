import React, { useEffect, useState } from 'react';
import type { ChatLocationPayload } from '../../types.js';
import { CharCounter, getCharState } from './CharCounter.js';
import { Button, Field, Input, Modal, Notice } from '../../../../../components/ui/index.js';
import { cn } from '../../../../../utils/cn.js';

const LABEL_MAX = 120;

interface ShareLocationModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: ChatLocationPayload) => Promise<void> | void;
}

/**
 * Simple lat/lng picker. A full map-picker UX would be nice but is out of
 * scope — keep the composer path honest until we wire in a map library.
 */
export const ShareLocationModal: React.FC<ShareLocationModalProps> = ({ open, onClose, onSubmit }) => {
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) setErr(null);
  }, [open]);

  const submit = async () => {
    const latN = Number(lat);
    const lngN = Number(lng);
    if (!Number.isFinite(latN) || latN < -90 || latN > 90) {
      setErr('Latitude must be between -90 and 90');
      return;
    }
    if (!Number.isFinite(lngN) || lngN < -180 || lngN > 180) {
      setErr('Longitude must be between -180 and 180');
      return;
    }
    const payload: ChatLocationPayload = { lat: latN, lng: lngN };
    if (label.trim()) payload.label = label.trim();
    setBusy(true);
    try {
      await onSubmit(payload);
      setLat('');
      setLng('');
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
      title="Share a location"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} loading={busy}>{busy ? 'Sending…' : 'Share'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Latitude">
            <Input value={lat} onChange={(e) => setLat(e.target.value)} placeholder="12.9716" inputMode="decimal" className="tabular-nums" autoFocus />
          </Field>
          <Field label="Longitude">
            <Input value={lng} onChange={(e) => setLng(e.target.value)} placeholder="77.5946" inputMode="decimal" className="tabular-nums" />
          </Field>
        </div>

        <Field label="Label (optional)">
          <div className="relative">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={LABEL_MAX}
              className={cn('pr-14', getCharState(label, LABEL_MAX) === 'over' && 'border-rose-400/60')}
              placeholder="Meeting spot"
            />
            <CharCounter value={label} max={LABEL_MAX} />
          </div>
        </Field>

        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Modal>
  );
};
