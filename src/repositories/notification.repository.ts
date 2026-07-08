import type { DbClient } from './base.repository.js';

export const notificationRepository = (db: DbClient) => ({
  async insert(tenantId: string, type: string, payload: Record<string, unknown>) {
    const result = await db.query<Record<string, unknown>>(
      `INSERT INTO notifications (tenant_id, type, payload)
       VALUES ($1, $2, $3)
       RETURNING id, tenant_id, type, payload, read_at, created_at`,
      [tenantId, type, JSON.stringify(payload)],
    );
    return result.rows[0]!;
  },

  async findByTenant(tenantId: string, limit = 20) {
    const result = await db.query<Record<string, unknown>>(
      'SELECT id, type, payload, read_at, created_at FROM notifications WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2',
      [tenantId, limit],
    );
    return result.rows;
  },

  async markRead(tenantId: string, id: string) {
    const result = await db.query<Record<string, unknown>>(
      'UPDATE notifications SET read_at = NOW() WHERE tenant_id = $1 AND id = $2 RETURNING id, read_at',
      [tenantId, id],
    );
    return result.rows[0] ?? null;
  },
});
