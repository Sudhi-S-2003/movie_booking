import { memo, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';

/**
 * Wrapping chip row rendered BELOW the bot bubble, only for the latest open
 * interactive message. Focus moves to the first chip when it appears (only
 * if the user isn't typing elsewhere).
 */
export const QuickReplies = memo(({ options, onReply, autoFocus }: {
  options: { id: string; label: string }[];
  onReply: (label: string) => void;
  autoFocus?: boolean;
}) => {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    const typing = active && (active as HTMLElement).isContentEditable;
    if (autoFocus && !typing) first.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="mt-2 flex flex-wrap gap-1.5"
      role="group"
      aria-label="Quick replies"
    >
      {options.map((o, i) => (
        <button
          key={o.id}
          ref={i === 0 ? first : undefined}
          type="button"
          onClick={() => onReply(o.label)}
          className="rounded-full border-[1.5px] border-primary bg-surface px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {o.label}
        </button>
      ))}
    </motion.div>
  );
});
QuickReplies.displayName = 'QuickReplies';
