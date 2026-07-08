import { randomUUID } from 'node:crypto';
import { db } from '../config/index.js';
import { leadDiscoveryRepository } from '../repositories/lead-discovery.repository.js';
import { leadDiscoveryQueueService } from './lead-discovery-queue.service.js';

export async function startDiscovery(tenantId: string, keyword: string, location: string): Promise<string> {
  const taskId = randomUUID();
  await leadDiscoveryRepository(db).create(tenantId, taskId, { keyword, location });
  await leadDiscoveryQueueService.enqueueLeadDiscovery({ tenantId, taskId, keyword, location });
  return taskId;
}

export async function getDiscoveryStatus(tenantId: string, taskId: string) {
  return leadDiscoveryRepository(db).findByTaskId(tenantId, taskId);
}
