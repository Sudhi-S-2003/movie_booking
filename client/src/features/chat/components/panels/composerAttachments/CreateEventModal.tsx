import React, { useEffect, useState } from 'react';
import type { ChatEventPayload } from '../../types.js';
import { CharCounter, getCharState } from './CharCounter.js';
import { Button, Field, Input, Modal, Notice, Textarea } from '../../../../../components/ui/index.js';
import { cn } from '../../../../../utils/cn.js';

const TITLE_MAX = 120;
const TITLE_MIN = 1;
const LOC_MAX   = 200;
const DESC_MAX  = 500;

const overCls = (over: boolean): string | false => over && 'border-rose-400/60';

interface CreateEventModalProps {
  open:     boolean;
  onClose:  () => void;
  onSubmit: (payload: ChatEventPayload) => Promise<void> | void;
}

/**
 * Schedule an event. `datetime-local` values are plain wall-clock strings
 * (no timezone), which we ship to the server as-is — `Date.parse` treats
 * them as local time on both sides. Good enough for the current product;
 * a proper timezone picker is out of scope.
 */
export const CreateEventModal: React.FC<CreateEventModalProps> = ({ open, onClose, onSubmit }) => {
  const [title,    setTitle]    = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt,   setEndsAt]   = useState('');
  const [loc,      setLoc]      = useState('');
  const [desc,     setDesc]     = useState('');
  const [busy,     setBusy]     = useState(false);
  const [err,      setErr]      = useState<string | null>(null);

  useEffect(() => {
    if (open) setErr(null);
  }, [open]);

  const submit = async () => {
    const t = title.trim();
    if (t.length < 1 || t.length > 120) { setErr('Title must be 1–120 characters'); return; }
    const s = startsAt.trim();
    if (!s || Number.isNaN(Date.parse(s))) { setErr('Valid start date/time is required'); return; }
    const payload: ChatEventPayload = { title: t, startsAt: s };
    if (endsAt.trim()) {
      const eTs = Date.parse(endsAt);
      if (Number.isNaN(eTs)) { setErr('End date/time is invalid'); return; }
      if (eTs < Date.parse(s)) { setErr('End must be at or after start'); return; }
      payload.endsAt = endsAt.trim();
    }
    if (loc.trim()) {
      if (loc.trim().length > 200) { setErr('Location must be ≤ 200 chars'); return; }
      payload.location = loc.trim();
    }
    if (desc.trim()) {
      if (desc.trim().length > 500) { setErr('Description must be ≤ 500 chars'); return; }
      payload.description = desc.trim();
    }
    setBusy(true);
    try {
      await onSubmit(payload);
      setTitle(''); setStartsAt(''); setEndsAt(''); setLoc(''); setDesc('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create an event"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} loading={busy}>{busy ? 'Sending…' : 'Share'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title">
          <div className="relative">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={TITLE_MAX}
              className={cn('pr-14', overCls(getCharState(title, TITLE_MAX, TITLE_MIN) === 'over'))}
              placeholder="Move-in walkthrough"
              autoFocus
            />
            <CharCounter value={title} max={TITLE_MAX} min={TITLE_MIN} />
          </div>
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts">
            <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </Field>
          <Field label="Ends (optional)">
            <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </Field>
        </div>

        <Field label="Location (optional)">
          <div className="relative">
            <Input
              value={loc}
              onChange={(e) => setLoc(e.target.value)}
              maxLength={LOC_MAX}
              className={cn('pr-14', overCls(getCharState(loc, LOC_MAX) === 'over'))}
              placeholder="123 Main St, SF"
            />
            <CharCounter value={loc} max={LOC_MAX} />
          </div>
        </Field>

        <Field label="Description (optional)">
          <div className="relative">
            <Textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              maxLength={DESC_MAX}
              rows={3}
              className={cn('resize-none pb-4 pr-14', overCls(getCharState(desc, DESC_MAX) === 'over'))}
              placeholder="Bring a copy of the signed contract."
            />
            {/* Inline progress bar — a quick glance at how much room is left. Caps visually at 100%. */}
            <div aria-hidden className="absolute bottom-1.5 left-3 right-3 h-0.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={cn('h-full', getCharState(desc, DESC_MAX) === 'over' ? 'bg-rose-400/70' : 'bg-primary/40')}
                style={{ width: `${Math.min(100, (desc.length / DESC_MAX) * 100)}%` }}
              />
            </div>
            <CharCounter value={desc} max={DESC_MAX} variant="textarea" />
          </div>
        </Field>

        {err && <Notice tone="error">{err}</Notice>}
      </div>
    </Modal>
  );
};
