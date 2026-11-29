import { memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot } from 'lucide-react';

interface TypingIndicatorProps {
  /** Bot typing arrives with userId null (+ the bot's name). */
  users: Array<{ userId: string | null; name: string }>;
}

const Dots = () => (
  <span className="flex gap-0.5" aria-hidden>
    {[0, 1, 2].map((i) => (
      <motion.span
        key={i}
        className="h-1.5 w-1.5 rounded-full bg-muted"
        animate={{ opacity: [0.35, 1, 0.35] }}
        transition={{ duration: 1, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
      />
    ))}
  </span>
);

export const TypingIndicator = memo(({ users }: TypingIndicatorProps) => {
  const bot = users.find((u) => !u.userId);
  const humans = users.filter((u) => !!u.userId);

  const label =
    humans.length === 0
      ? ''
      : humans.length === 1
        ? `${humans[0]!.name} is typing`
        : humans.length === 2
          ? `${humans[0]!.name} and ${humans[1]!.name} are typing`
          : `${humans[0]!.name} and ${humans.length - 1} others are typing`;

  return (
    <AnimatePresence initial={false}>
      {bot && (
        <motion.div
          key="bot"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="flex items-end gap-2 px-3 py-1.5 sm:px-4"
          role="status"
          aria-label={`${bot.name} is typing`}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Bot size={15} />
          </span>
          <span className="flex flex-col items-start">
            <span className="mb-0.5 px-1 text-[11px] font-medium text-muted">{bot.name}</span>
            <span className="flex h-8 items-center rounded-[18px] rounded-tl-[6px] bg-surface-2 px-3 shadow-sm"><Dots /></span>
          </span>
        </motion.div>
      )}
      {label && (
        <motion.div
          key="humans"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          className="flex items-center gap-2 px-4 py-1.5"
          role="status"
        >
          <Dots />
          <span className="text-xs font-medium text-muted">{label}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

TypingIndicator.displayName = 'TypingIndicator';
