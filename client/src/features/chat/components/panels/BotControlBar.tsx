import { memo, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, Hourglass, Headset, UserRound } from 'lucide-react';
import { Button } from '../../../../components/ui/index.js';
import type { ControlAction } from '../hooks/useConversationControl.js';
import type { ConversationControl } from '../../../../services/api/chatbotControl.api.js';

const elapsed = (iso: string | null): string => {
  if (!iso) return '';
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

/**
 * Strip under the chat header for bot-bound conversations: shows who is
 * answering (bot / waiting for the team with elapsed time / live agent) and
 * the relevant action. End users: "Talk to a person" ↔ "Back to the bot".
 * Staff: "Take over" (bot/waiting) and "Hand back to bot" (live).
 * Renders nothing when the conversation has no bot binding.
 */
export const BotControlBar = memo(({ control, pending, run, isStaff, currentUserId }: {
  control: ConversationControl | null;
  pending: ControlAction | null;
  run: (a: ControlAction) => Promise<void>;
  isStaff: boolean;
  currentUserId?: string | undefined;
}) => {
  const [, tick] = useState(0);

  // Re-render every second while waiting so the elapsed time stays live.
  useEffect(() => {
    if (control?.mode !== 'waiting') return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [control?.mode]);

  if (!control) return null;

  const mine = control.assignedTo?.userId === currentUserId;
  const chip =
    control.mode === 'bot'
      ? { icon: <Bot size={14} />, text: 'Bot is answering', tone: 'bg-primary/10 text-primary' }
      : control.mode === 'waiting'
        ? { icon: <Hourglass size={14} />, text: `Waiting for the team… ${elapsed(control.requestedAt ?? control.since)}`, tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' }
        : { icon: <UserRound size={14} />, text: mine ? 'You are chatting live' : `Chatting with ${control.assignedTo?.name ?? 'the team'}`, tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' };

  return (
    <AnimatePresence initial={false}>
      <motion.div
        key={control.mode}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-3 py-1.5 sm:px-4"
        role="status"
        aria-live="polite"
      >
        <span className={`inline-flex min-w-0 items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-xs font-medium ${chip.tone}`}>
          {chip.icon}
          <span className="truncate">{chip.text}</span>
        </span>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {isStaff ? (
            control.mode === 'live' ? (
              <Button size="sm" variant="secondary" loading={pending === 'handBack'} disabled={!!pending} onClick={() => void run('handBack')}>
                <Bot size={14} /> Hand back to bot
              </Button>
            ) : (
              <Button size="sm" loading={pending === 'takeOver'} disabled={!!pending} onClick={() => void run('takeOver')}>
                <Headset size={14} /> Take over
              </Button>
            )
          ) : control.mode === 'bot' ? (
            <Button size="sm" variant="secondary" loading={pending === 'requestHuman'} disabled={!!pending} onClick={() => void run('requestHuman')}>
              <UserRound size={14} /> Talk to a person
            </Button>
          ) : control.mode === 'waiting' ? (
            <Button size="sm" variant="ghost" loading={pending === 'backToBot'} disabled={!!pending} onClick={() => void run('backToBot')}>
              <Bot size={14} /> Back to the bot
            </Button>
          ) : null}
        </div>
      </motion.div>
    </AnimatePresence>
  );
});

BotControlBar.displayName = 'BotControlBar';
