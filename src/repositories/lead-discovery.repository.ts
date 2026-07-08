import type { DbClient } from './base.repository.js';
import type { LeadDiscoveryResult, LeadDiscoveryStatus, CreateLeadDiscoveryDto, ApifyPlaceResult } from '../models/lead-discovery.model.js';

function mapRow(row: Record<string, unknown>): LeadDiscoveryResult {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    taskId: row['task_id'] as string,
    keyword: row['keyword'] as string,
    location: row['location'] as string,
    status: row['status'] as LeadDiscoveryStatus,
    results: (row['results'] as ApifyPlaceResult[] | null) ?? null,
    resultCount: parseInt(row['result_count'] as string, 10),
    errorMessage: (row['error_message'] as string | null) ?? null,
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}

export function leadDiscoveryRepository(db: DbClient) {
  return {
    async create(tenantId: string, taskId: string, dto: CreateLeadDiscoveryDto): Promise<LeadDiscoveryResult> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO lead_discovery_results (tenant_id, task_id, keyword, location)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [tenantId, taskId, dto.keyword, dto.location],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async findByTaskId(tenantId: string, taskId: string): Promise<LeadDiscoveryResult | null> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM lead_discovery_results WHERE tenant_id = $1 AND task_id = $2`,
        [tenantId, taskId],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async updateStatus(
      tenantId: string,
      taskId: string,
      status: LeadDiscoveryStatus,
      results?: ApifyPlaceResult[],
      errorMessage?: string,
    ): Promise<void> {
      await db.query(
        `UPDATE lead_discovery_results
         SET status = $3, results = $4, error_message = $5, updated_at = NOW()
         WHERE tenant_id = $1 AND task_id = $2`,
        [tenantId, taskId, status, results ? JSON.stringify(results) : null, errorMessage ?? null],
      );
    },

    async updateResultCount(tenantId: string, taskId: string, count: number): Promise<void> {
      await db.query(
        `UPDATE lead_discovery_results SET result_count = $3, updated_at = NOW()
         WHERE tenant_id = $1 AND task_id = $2`,
        [tenantId, taskId, count],
      );
    },
  };
}
