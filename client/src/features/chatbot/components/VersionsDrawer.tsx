import { useQuery } from '@tanstack/react-query';
import { History, CheckCircle2 } from 'lucide-react';
import { Drawer, Button, QueryState, EmptyState } from '../../../components/ui/index.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { toast } from '../../../utils/toast.js';
import { chatbotApi, errorMessage } from '../api.js';
import type { Bot, BotDefinition } from '../types.js';

export const VersionsDrawer = ({ bot, open, onClose, onRolledBack }: {
  bot: Bot; open: boolean; onClose: () => void;
  onRolledBack: (r: { bot: Bot; draft: BotDefinition }, restored: boolean) => void;
}) => {
  const q = useQuery({ queryKey: ['chatbot-versions', bot.id, bot.liveVersion], queryFn: () => chatbotApi.versions(bot.id), enabled: open });
  const rollback = async (version: number) => {
    const ok = await confirmDialog({ title: `Make version ${version} live?`, message: 'People will get this version right away. Your current draft is replaced with it too, so you can keep editing from there.', confirmText: 'Make live', tone: 'warning' });
    if (!ok) return;
    try { onRolledBack(await chatbotApi.rollback(bot.id, version, true), true); toast.success(`Version ${version} is live`); } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <Drawer open={open} onClose={onClose} title="Version history" description="Every publish is saved. Go back to any version in one click.">
      <QueryState isLoading={q.isLoading} error={q.error}>
        {!q.data?.length ? <EmptyState icon={<History />} title="Not published yet" description="Publish to create the first version." /> : (
          <ol className="space-y-2">
            {q.data.map((v) => (
              <li key={v.version} className="flex items-center gap-3 rounded-ui border border-line p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">Version {v.version}{v.live && <span className="flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Live</span>}</div>
                  <div className="truncate text-xs text-muted">{new Date(v.publishedAt).toLocaleString()}{v.note ? ` · ${v.note}` : ''}</div>
                </div>
                {!v.live && <Button size="sm" variant="secondary" onClick={() => void rollback(v.version)}>Make live</Button>}
              </li>
            ))}
          </ol>
        )}
      </QueryState>
    </Drawer>
  );
};

export default VersionsDrawer;
