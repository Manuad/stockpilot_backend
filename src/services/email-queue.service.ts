import { Queue } from 'bullmq';
import { env } from '../config/index.js';

export interface EmailJobPayload {
  tenantId: string;
  to: string;
  subject: string;
  body: string;
  orderId?: string;
}

const emailQueue = new Queue<EmailJobPayload>('email-queue', {
  connection: { url: env.redisUrl, maxRetriesPerRequest: null, lazyConnect: true },
});

export const emailQueueService = {
  async enqueueEmail(payload: EmailJobPayload): Promise<void> {
    await emailQueue.add('email-send', payload, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
    });
  },
};
