import type { Response } from 'express';
import { Redis } from 'ioredis';
import { env } from '../config/env.js';

type SseClient = { tenantId: string; res: Response };

const clients: SseClient[] = [];

// Dedicated subscriber — cannot share with the publish instance (ioredis rule)
const subscriber = new Redis(env.redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
subscriber.on('error', () => { /* handled at connect */ });

let subscribed = false;

async function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;
  await subscriber.connect();
  await subscriber.psubscribe('sse:*');
  subscriber.on('pmessage', (_pattern, channel, message) => {
    const tenantId = channel.replace('sse:', '');
    for (const c of clients) {
      if (c.tenantId === tenantId) {
        c.res.write(`data: ${message}\n\n`);
      }
    }
  });
}

export const sseService = {
  async addClient(tenantId: string, res: Response): Promise<() => void> {
    await ensureSubscribed();
    const client: SseClient = { tenantId, res };
    clients.push(client);
    return () => {
      const idx = clients.indexOf(client);
      if (idx !== -1) clients.splice(idx, 1);
    };
  },
};
