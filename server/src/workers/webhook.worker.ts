/**
 * Webhook delivery worker: consumes the `webhook-deliveries` queue. Each job
 * is one delivery attempt; a thrown error makes BullMQ retry with the
 * queue's exponential backoff, and the final attempt is told so it can mark
 * the delivery failed and count it against the endpoint.
 */
import { Worker } from 'bullmq';
import { getRedisConnection } from '../queues/connection.js';
import { WEBHOOK_QUEUE_NAME, type WebhookJob } from '../modules/webhooks/webhook.queue.js';
import { attemptDelivery, MAX_ATTEMPTS } from '../modules/webhooks/webhook.delivery.js';

let worker: Worker<WebhookJob> | null = null;

export const startWebhookWorker = (): void => {
  const connection = getRedisConnection();
  if (!connection) {
    console.warn('[WebhookWorker] Redis unavailable — webhook worker not started');
    return;
  }
  worker = new Worker<WebhookJob>(
    WEBHOOK_QUEUE_NAME,
    async (job) => {
      const attempts = job.opts.attempts ?? MAX_ATTEMPTS;
      const isFinal = job.attemptsMade + 1 >= attempts;
      await attemptDelivery(job.data.deliveryId, isFinal);
    },
    { connection, concurrency: 20 },
  );
  worker.on('error', (err) => console.warn('[WebhookWorker] error:', err.message));
  console.log('🪝 Webhook worker started');
};

export const stopWebhookWorker = async (): Promise<void> => {
  if (worker) await worker.close();
  worker = null;
};
