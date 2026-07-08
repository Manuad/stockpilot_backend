import { Queue } from 'bullmq';
import { env } from '../config/index.js';

export interface CampaignSendJobPayload {
  tenantId: string;
  campaignId: string;
}

const campaignQueue = new Queue<CampaignSendJobPayload>('campaign-queue', {
  connection: { url: env.redisUrl, maxRetriesPerRequest: null, lazyConnect: true },
});

export const campaignQueueService = {
  async enqueueCampaignSend(payload: CampaignSendJobPayload): Promise<void> {
    await campaignQueue.add('campaign-send', payload, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
    });
  },
};
