import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Avatar, EmptyState, Spinner } from '../../../components/ui/index.js';
import { chatbotApi } from '../api.js';
import { TestChat } from '../components/TestChat.js';
import type { RunState } from '../types.js';

/** Public, signed, expiring preview of a bot's draft (no login, nothing sent or billed). */
export const BotPreviewPage = () => {
  const { token = '' } = useParams<{ token: string }>();
  const info = useQuery({ queryKey: ['bot-preview', token], queryFn: () => chatbotApi.previewInfo(token), retry: false });
  const run = useCallback((input: string, state: RunState | null, firstContact: boolean) => chatbotApi.previewTest(token, { input, state, firstContact }), [token]);
  if (info.isLoading) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;
  if (!info.data) return <div className="flex min-h-dvh items-center justify-center p-4"><EmptyState title="This preview link has expired" description="Ask the bot owner for a new link." /></div>;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-0 sm:p-6">
      <div className="flex h-dvh w-full flex-col overflow-hidden border-line bg-surface sm:h-[640px] sm:max-w-md sm:rounded-2xl sm:border sm:shadow-xl">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Avatar name={info.data.name} src={info.data.avatarUrl || null} />
          <div><div className="text-sm font-semibold text-ink">{info.data.name}</div><div className="text-xs text-muted">Preview — not published yet</div></div>
        </div>
        <div className="min-h-0 flex-1"><TestChat run={run} title="Try the conversation" compact /></div>
      </div>
    </div>
  );
};

export default BotPreviewPage;
