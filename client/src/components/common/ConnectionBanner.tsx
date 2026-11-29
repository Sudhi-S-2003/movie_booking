import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useSocketStatus } from '../../services/socket/index.js';

/** Show the banner only if reconnecting lasts longer than this (no flicker on blips). */
const SHOW_AFTER_MS = 2_500;

/** Subtle global "Reconnecting…" pill while live updates are down. */
export const ConnectionBanner = () => {
  const status = useSocketStatus((s) => s.status);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (status !== 'reconnecting') { setVisible(false); return; }
    const t = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [status]);

  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4"
    >
      <span className="flex items-center gap-2 rounded-ui border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-ink shadow-sm backdrop-blur">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        Reconnecting… live updates paused
      </span>
    </div>
  );
};
