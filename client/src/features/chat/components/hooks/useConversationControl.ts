import { useCallback, useEffect, useState } from 'react';
import { chatbotControlApi, type ConversationControl } from '../../../../services/api/chatbotControl.api.js';
import { chatMessagesSocket } from '../../../../services/socket/chat/index.js';
import { toast } from '../../../../utils/toast.js';

export type ControlAction = 'requestHuman' | 'backToBot' | 'takeOver' | 'handBack';

/**
 * Bot ↔ live-agent control for one conversation. `control` is null when the
 * conversation has no bot binding (404/403 → no header control). Live via
 * `conversation_control_changed` on the conversation room.
 */
export const useConversationControl = (conversationId: string | undefined, enabled = true) => {
  const [control, setControl] = useState<ConversationControl | null>(null);
  const [pending, setPending] = useState<ControlAction | null>(null);

  useEffect(() => {
    setControl(null);
    if (!conversationId || !enabled) return;
    let alive = true;
    chatbotControlApi.getControl(conversationId)
      .then((c) => { if (alive) setControl(c); })
      .catch(() => { /* not bot-bound */ });
    const off = chatMessagesSocket.on('conversation_control_changed', (c) => {
      if (c.conversationId === conversationId) setControl((prev) => ({ ...c, ...(prev?.canManage !== undefined ? { canManage: prev.canManage } : {}) }));
    });
    return () => { alive = false; off(); };
  }, [conversationId, enabled]);

  const run = useCallback(async (action: ControlAction) => {
    if (!conversationId || pending) return;
    setPending(action);
    try {
      setControl(await chatbotControlApi[action](conversationId));
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setPending(null);
    }
  }, [conversationId, pending]);

  return { control, pending, run };
};
