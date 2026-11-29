import React, { useEffect, useState } from 'react';
import type { ChatContactPayload } from '../../types.js';
import { CharCounter, getCharState } from './CharCounter.js';
import { Button, Field, Input, Modal, Notice } from '../../../../../components/ui/index.js';
import { cn } from '../../../../../utils/cn.js';

const NAME_MAX  = 120;
const CODE_MAX  = 5;
const CODE_MIN  = 2;
const PHONE_MAX = 20;
const PHONE_MIN = 3;

const overCls = (over: boolean): string | false => over && 'border-rose-400/60';

interface ShareContactModalProps {
  open:     boolean;
  onClose:  () => void;
  onSubmit: (payload: ChatContactPayload) => Promise<void> | void;
}

/**
 * Small modal for sharing a contact. Country code defaults to `+91` per
 * product spec; Escape + click-outside both dismiss.
 */
export const ShareContactModal: React.FC<ShareContactModalProps> = ({ open, onClose, onSubmit }) => {
  const [name,  setName]  = useState('');
  const [code,  setCode]  = useState('+91');
  const [phone, setPhone] = useState('');
  const [busy,  setBusy]  = useState(false);
  const [err,   setErr]   = useState<string | null>(null);

  useEffect(() => {
    if (open) setErr(null);
  }, [open]);

  const validate = (): ChatContactPayload | null => {
    const p = phone.trim();
    const c = code.trim();
    if (p.length < 3 || p.length > 20) { setErr('Phone must be 3–20 characters'); return null; }
    if (!/^\+\d{1,4}$/.test(c))        { setErr('Country code looks like +91');   return null; }
    const out: ChatContactPayload = { phone: p, countryCode: c };
    if (name.trim()) out.name = name.trim();
    return out;
  };

  const submit = async () => {
    const payload = validate();
    if (!payload) return;
    setBusy(true);
    try {
      await onSubmit(payload);
      setName(''); setPhone(''); setCode('+91');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share a contact"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} loading={busy}>{busy ? 'Sending…' : 'Share'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name (optional)">
          <div className="relative">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX}
              className={cn('pr-14', overCls(getCharState(name, NAME_MAX) === 'over'))}
              placeholder="Alex"
              autoFocus
            />
            <CharCounter value={name} max={NAME_MAX} />
          </div>
        </Field>

        <Field label="Phone">
          <div className="flex gap-2">
            <div className="relative w-24">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={CODE_MAX}
                aria-label="Country code"
                className={cn('pr-10 tabular-nums', overCls(getCharState(code, CODE_MAX, CODE_MIN) === 'over'))}
              />
              <CharCounter value={code} max={CODE_MAX} min={CODE_MIN} />
            </div>
            <div className="relative flex-1">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={PHONE_MAX}
                className={cn('pr-14 tabular-nums', overCls(getCharState(phone, PHONE_MAX, PHONE_MIN) === 'over'))}
                placeholder="9876543210"
                inputMode="tel"
              />
              <CharCounter value={phone} max={PHONE_MAX} min={PHONE_MIN} />
            </div>
          </div>
        </Field>

        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Modal>
  );
};
