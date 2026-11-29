// ─────────────────────────────────────────────────────────────────────────────
// webhook.dispatcher — background loop for the webhook outbox.
//
// Every tick: publish due OutboxEvents (webhook.outbox) and, when Redis is
// unavailable, run due inline delivery retries (webhook.queue). Started by
// the worker process (src/worker.ts) and by the API server (src/server.ts)
// as an in-process fallback when no worker runs. Concurrent loops are safe:
// every row is claimed with a lease before it is processed.
// ─────────────────────────────────────────────────────────────────────────────

import './webhook.publisher.js'; // wires the outbox fan-out
import { dispatchPendingOutbox } from './webhook.outbox.js';
import { sweepInlineDeliveries } from './webhook.queue.js';

export const OUTBOX_TICK_MS = 5_000;

let timer: NodeJS.Timeout | null = null;
let running = false;

export const runDispatcherTick = async (): Promise<{ events: number; deliveries: number }> => {
  if (running) return { events: 0, deliveries: 0 };
  running = true;
  try {
    const events = await dispatchPendingOutbox();
    const deliveries = await sweepInlineDeliveries();
    return { events, deliveries };
  } finally {
    running = false;
  }
};

export const startOutboxDispatcher = (intervalMs = OUTBOX_TICK_MS): void => {
  if (timer) return;
  timer = setInterval(() => {
    runDispatcherTick().catch((err) => console.warn('[webhooks] dispatcher tick failed:', (err as Error)?.message));
  }, intervalMs);
  timer.unref?.();
};

export const stopOutboxDispatcher = (): void => {
  if (timer) clearInterval(timer);
  timer = null;
};
