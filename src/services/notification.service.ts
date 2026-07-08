import { db } from '../config/index.js';
import { redis } from '../config/redis.js';
import { notificationRepository } from '../repositories/notification.repository.js';
import type { KanbanCard } from '../models/kanban-card.model.js';

export const notificationService = {
  async notifyBlockedOrderAsync(tenantId: string, card: KanbanCard, clientName: string): Promise<void> {
    try {
      const payload = {
        orderId: card.id,
        orderNumber: card.orderNumber,
        clientName,
      };
      await notificationRepository(db).insert(tenantId, 'order_blocked', payload);
      await redis.publish(`sse:${tenantId}`, JSON.stringify({ type: 'order_blocked', ...payload }));
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', message: 'SSE notification publish failed', tenantId, error: String(err) }));
    }
  },
};
