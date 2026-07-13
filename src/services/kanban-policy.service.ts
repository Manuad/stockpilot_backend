import { db } from '../config/index.js';
import { kanbanPolicyRepository } from '../repositories/kanban-policy.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import type { KanbanColumnPolicy, KanbanPolicyEntry, PolicyColumnName } from '../models/kanban-policy.model.js';

const POLICY_COLUMNS: PolicyColumnName[] = ['backlog', 'new', 'todo', 'awaiting_restock', 'done'];

export const kanbanPolicyService = {
  async getPolicies(tenantId: string): Promise<KanbanColumnPolicy[]> {
    const repo = kanbanPolicyRepository(db);
    const saved = await repo.getPoliciesByTenant(tenantId);
    const byColumn = new Map(saved.map(p => [p.columnName, p]));

    return POLICY_COLUMNS.map(col => {
      const existing = byColumn.get(col);
      if (existing) return existing;
      return {
        id: '',
        tenantId,
        columnName: col,
        wipLimit: null,
        maxTimeHours: null,
        updatedAt: new Date(),
      };
    });
  },

  async updatePolicies(
    tenantId: string,
    actorId: string,
    dto: { policies: KanbanPolicyEntry[] },
  ): Promise<KanbanColumnPolicy[]> {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const policyRepo = kanbanPolicyRepository(client);
      const auditRepo = auditLogRepository(client);

      const updated = await policyRepo.upsertPolicies(tenantId, dto.policies);

      await auditRepo.insert(tenantId, {
        actorId,
        action: 'kanban_policy_updated',
        payload: { policies: dto.policies },
      });

      await client.query('COMMIT');

      // Rebuild full list with defaults for columns not returned
      const byColumn = new Map(updated.map(p => [p.columnName, p]));
      return POLICY_COLUMNS.map(col => {
        const existing = byColumn.get(col);
        if (existing) return existing;
        return {
          id: '',
          tenantId,
          columnName: col,
          wipLimit: null,
          maxTimeHours: null,
          updatedAt: new Date(),
        };
      });
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    } finally {
      client.release();
    }
  },
};
