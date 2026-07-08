import type { DbClient } from '../repositories/base.repository.js';
import type { AlertStatus } from '../models/inventory-item.model.js';
import { db } from '../config/index.js';
import { userRepository } from '../repositories/user.repository.js';
import { emailQueueService } from './email-queue.service.js';
import { composeCriticalAlertEmail } from './email-composer.js';

export function evaluateAlertStatus(
  quantity: number,
  warningThreshold: number,
  criticalThreshold: number,
): AlertStatus {
  if (quantity <= criticalThreshold) return 'critical';
  if (quantity <= warningThreshold) return 'warning';
  return null;
}

export async function applyAlertStatus(
  dbClient: DbClient,
  tenantId: string,
  itemId: string,
  newStatus: AlertStatus,
): Promise<void> {
  await dbClient.query(
    'UPDATE inventory_items SET alert_status = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2',
    [tenantId, itemId, newStatus],
  );
}

export async function enqueueCriticalAlertEmailAsync(
  tenantId: string,
  itemId: string,
  itemName: string,
  itemSku: string,
  currentStock: number,
  criticalThreshold: number,
): Promise<void> {
  try {
    const emails = await userRepository(db).findEmailsByRole(tenantId, ['admin', 'super_admin']);
    if (emails.length === 0) {
      console.warn(JSON.stringify({ level: 'warn', message: 'No admin emails found for critical alert', tenantId, itemId }));
      return;
    }
    const { subject, body } = composeCriticalAlertEmail(itemName, itemSku, currentStock, criticalThreshold);
    for (const email of emails) {
      await emailQueueService.enqueueEmail({ tenantId, to: email, subject, body });
    }
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', message: 'Critical alert email enqueue failed', tenantId, itemId, error: String(err) }));
  }
}
