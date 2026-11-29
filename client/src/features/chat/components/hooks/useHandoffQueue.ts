import { useCallback, useEffect, useRef, useState } from 'react';
import { chatbotControlApi, type HandoffItem } from '../../../../services/api/chatbotControl.api.js';
import { chatListSocket } from '../../../../services/socket/chat/index.js';
import { supportListSocket } from '../../../../services/socket/support/index.js';

/**
 * Staff hand-off queue (waiting + live), oldest request first. `available`
 * is false when the API refuses (not staff). Refetches (debounced) on
 * `handoff_queue_changed` from the chat-list and support-list namespaces.
 */
export const useHandoffQueue = (enabled: boolean) => {
  const [waiting, setWaiting] = useState<HandoffItem[]>([]);
  const [live, setLive] = useState<HandoffItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [w, l] = await Promise.all([chatbotControlApi.handoffs('waiting'), chatbotControlApi.handoffs('live')]);
      setWaiting(w);
      setLive(l);
      setAvailable(true);
    } catch {
      setAvailable(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const schedule = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void refresh(), 300);
    };
    const offs = [
      chatListSocket.on('handoff_queue_changed', schedule),
      supportListSocket.on('handoff_queue_changed', schedule),
    ];
    return () => { offs.forEach((off) => off()); window.clearTimeout(timer.current); };
  }, [enabled, refresh]);

  return { waiting, live, loading, available, refresh };
};
