import { Queue } from 'bullmq';
import { env } from '../config/index.js';

export interface LeadDiscoveryJobPayload {
  tenantId: string;
  taskId: string;
  keyword: string;
  location: string;
}

const leadDiscoverQueue = new Queue<LeadDiscoveryJobPayload>('leads-discover-queue', {
  connection: { url: env.redisUrl, maxRetriesPerRequest: null, lazyConnect: true },
});

export const leadDiscoveryQueueService = {
  async enqueueLeadDiscovery(payload: LeadDiscoveryJobPayload): Promise<void> {
    await leadDiscoverQueue.add('leads-discover', payload, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
    });
  },
};
