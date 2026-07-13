import type { DbClient } from './base.repository.js';
import type { KanbanColumnPolicy, KanbanPolicyEntry, PolicyColumnName } from '../models/kanban-policy.model.js';

const POLICY_COLUMNS: PolicyColumnName[] = ['backlog', 'new', 'todo', 'awaiting_restock', 'done'];

const mapRow = (row: Record<string, unknown>): KanbanColumnPolicy => ({
  id: row['id'] as string,
  tenantId: row['tenant_id'] as string,
  columnName: row['column_name'] as PolicyColumnName,
  wipLimit: (row['wip_limit'] as number | null) ?? null,
  maxTimeHours: (row['max_time_hours'] as number | null) ?? null,
  updatedAt: row['updated_at'] as Date,
});

export const kanbanPolicyRepository = (db: DbClient) => ({
  async getPoliciesByTenant(tenantId: string): Promise<KanbanColumnPolicy[]> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT id, tenant_id, column_name, wip_limit, max_time_hours, updated_at
       FROM kanban_column_policies
       WHERE tenant_id = $1
       ORDER BY column_name`,
      [tenantId],
    );
    return result.rows.map(mapRow);
  },

  async upsertPolicies(tenantId: string, policies: KanbanPolicyEntry[]): Promise<KanbanColumnPolicy[]> {
    const results: KanbanColumnPolicy[] = [];
    for (const entry of policies) {
      if (!POLICY_COLUMNS.includes(entry.columnName)) continue;
      const res = await db.query<Record<string, unknown>>(
        `INSERT INTO kanban_column_policies (tenant_id, column_name, wip_limit, max_time_hours, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (tenant_id, column_name) DO UPDATE
           SET wip_limit = EXCLUDED.wip_limit,
               max_time_hours = EXCLUDED.max_time_hours,
               updated_at = NOW()
         RETURNING id, tenant_id, column_name, wip_limit, max_time_hours, updated_at`,
        [tenantId, entry.columnName, entry.wipLimit ?? null, entry.maxTimeHours ?? null],
      );
      const row = res.rows[0];
      if (row) results.push(mapRow(row));
    }
    return results;
  },
});
