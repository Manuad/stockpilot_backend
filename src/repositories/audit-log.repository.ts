import type { DbClient } from './base.repository.js';
import type { AuditLog, AuditLogEntry, CreateAuditLogDto } from '../models/audit-log.model.js';

const mapRow = (row: Record<string, unknown>): AuditLog => ({
  id: row['id'] as string,
  tenantId: row['tenant_id'] as string,
  actorId: row['actor_id'] as string,
  action: row['action'] as string,
  payload: row['payload'] as Record<string, unknown>,
  createdAt: row['created_at'] as Date,
});

const mapEntryRow = (row: Record<string, unknown>): AuditLogEntry => ({
  ...mapRow(row),
  actorEmail: (row['actor_email'] as string | null) ?? null,
});

export const auditLogRepository = (db: DbClient) => ({
  async insert(tenantId: string, entry: CreateAuditLogDto): Promise<AuditLog> {
    const result = await db.query<Record<string, unknown>>(
      `INSERT INTO audit_log (tenant_id, actor_id, action, payload)
       VALUES ($1, $2, $3, $4)
       RETURNING id, tenant_id, actor_id, action, payload, created_at`,
      [tenantId, entry.actorId, entry.action, entry.payload],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Insert did not return a row');
    return mapRow(row);
  },

  async findByTenant(
    tenantId: string,
    params: { page: number; limit: number },
  ): Promise<{ entries: AuditLogEntry[]; total: number }> {
    const offset = (params.page - 1) * params.limit;
    const result = await db.query<Record<string, unknown>>(
      `SELECT al.id, al.tenant_id, al.actor_id, al.action, al.payload, al.created_at,
              u.email AS actor_email
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.actor_id AND u.tenant_id = al.tenant_id
       WHERE al.tenant_id = $1
       ORDER BY al.created_at DESC
       LIMIT $2 OFFSET $3`,
      [tenantId, params.limit, offset],
    );
    const countResult = await db.query<Record<string, unknown>>(
      'SELECT COUNT(*) AS count FROM audit_log WHERE tenant_id = $1',
      [tenantId],
    );
    const total = parseInt((countResult.rows[0]?.['count'] as string) ?? '0', 10);
    const entries = result.rows.map(mapEntryRow);
    return { entries, total };
  },
});
