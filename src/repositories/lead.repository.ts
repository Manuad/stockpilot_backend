import type { DbClient } from './base.repository.js';
import type { Lead, CreateLeadDto } from '../models/lead.model.js';

function mapRow(row: Record<string, unknown>): Lead {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    name: row['name'] as string,
    address: row['address'] as string,
    phone: row['phone'] as string,
    rating: row['rating'] !== null ? parseFloat(row['rating'] as string) : null,
    reviewsCount: row['reviews_count'] !== null ? parseInt(row['reviews_count'] as string, 10) : null,
    priority: parseInt(row['priority'] as string, 10),
    status: row['status'] as Lead['status'],
    assignedTo: (row['assigned_to'] as string | null) ?? null,
    createdAt: row['created_at'] as string,
  };
}

export function leadRepository(db: DbClient) {
  return {
    async create(tenantId: string, dto: CreateLeadDto): Promise<Lead> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO leads (tenant_id, name, address, phone, rating, reviews_count, priority, assigned_to)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          tenantId,
          dto.name,
          dto.address,
          dto.phone,
          dto.rating ?? null,
          dto.reviewsCount ?? null,
          dto.priority ?? 3,
          dto.assignedTo ?? null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },
  };
}
