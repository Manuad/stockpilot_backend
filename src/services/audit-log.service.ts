import { db } from '../config/index.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import type { AuditLogEntryWithLabel } from '../models/audit-log.model.js';

function resolveActorLabel(actorEmail: string | null, payload: Record<string, unknown>): string {
  if (payload['godmodeSession'] === true) {
    return `Godmode — ${actorEmail ?? 'desconocido'}`;
  }
  return actorEmail ?? 'Sistema';
}

function summarizePayload(action: string, payload: Record<string, unknown>): string {
  if (action === 'stock_entry') {
    const items = payload['items'] as Array<{ sku: string; delta: number }> | undefined;
    if (items?.length) {
      const summary = items
        .map(i => `+${i.delta} a ${i.sku}`)
        .join(', ');
      return summary.length > 120 ? summary.slice(0, 117) + '...' : summary;
    }
  }
  if (action === 'inventory_item_created') {
    const sku = payload['sku'] as string | undefined;
    const name = payload['name'] as string | undefined;
    return `SKU: ${sku ?? '–'} — ${name ?? '–'}`;
  }
  if (action === 'GODMODE_IMPERSONATION_START') {
    const targetTenantId = payload['targetTenantId'] as string | undefined;
    return `Impersonación de tenant ${targetTenantId ?? '–'}`;
  }
  if (action === 'remision_printed') {
    const orderNumber = payload['orderNumber'] as string | undefined;
    return `Remisión del pedido #${orderNumber ?? '–'}`;
  }
  const str = JSON.stringify(payload);
  return str.length > 120 ? str.slice(0, 117) + '...' : str;
}

export const auditLogService = {
  async listAuditLog(
    tenantId: string,
    params: { page: number; limit: number },
  ): Promise<{ entries: AuditLogEntryWithLabel[]; total: number; page: number; limit: number }> {
    const repo = auditLogRepository(db);
    const { entries, total } = await repo.findByTenant(tenantId, params);

    const withLabels: AuditLogEntryWithLabel[] = entries.map(entry => ({
      id: entry.id,
      actorLabel: resolveActorLabel(entry.actorEmail, entry.payload),
      action: entry.action,
      payloadSummary: summarizePayload(entry.action, entry.payload),
      createdAt: entry.createdAt,
    }));

    return { entries: withLabels, total, page: params.page, limit: params.limit };
  },
};
