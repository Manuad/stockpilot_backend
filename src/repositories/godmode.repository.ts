import type { DbClient } from './base.repository.js';
import type { TenantHealthSummary, TenantRow } from '../models/godmode.model.js';

interface CountRow {
  total: string;
}

export const godmodeRepository = (db: DbClient) => ({
  async getActiveTenantCount(): Promise<number> {
    const result = await db.query<CountRow>('SELECT COUNT(*) AS total FROM tenants');
    return parseInt(result.rows[0]!.total, 10);
  },

  async getTenantsWithCriticalAlerts(): Promise<TenantHealthSummary[]> {
    const result = await db.query<TenantRow>(
      `SELECT DISTINCT t.id, t.name
      FROM tenants t
      INNER JOIN inventory_items ii ON ii.tenant_id = t.id
      WHERE ii.alert_status = 'critical'
      ORDER BY t.name ASC`,
    );
    return result.rows.map(r => ({ id: r.id, name: r.name }));
  },

  async getTenantsWithApiErrors(): Promise<TenantHealthSummary[]> {
    const result = await db.query<TenantRow>(
      `SELECT DISTINCT t.id, t.name
      FROM tenants t
      INNER JOIN audit_log al ON al.tenant_id = t.id
      WHERE al.created_at >= NOW() - INTERVAL '24 hours'
        AND al.action IN ('ORDER_VALIDATION_FAILED', 'TOKEN_INVALID', 'ORDER_BLOCKED', 'TOKEN_REVOKED_ACCESS_ATTEMPT')
      ORDER BY t.name ASC`,
    );
    return result.rows.map(r => ({ id: r.id, name: r.name }));
  },
});
