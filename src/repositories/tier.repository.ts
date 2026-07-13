import type { DbClient } from './base.repository.js';
import type { CustomerTier, CreateTierDto, UpdateTierDto } from '../models/tier.model.js';

function mapRow(row: Record<string, unknown>): CustomerTier {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    name: row['name'] as string,
    minBimonthlyConsumption: parseFloat(row['min_bimonthly_consumption'] as string),
    fixedDiscountPercentage: parseFloat(row['fixed_discount_percentage'] as string),
    markupPercentage: parseFloat(row['markup_percentage'] as string ?? '0'),
    logisticsEnabled: row['logistics_enabled'] as boolean,
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}

export function tierRepository(db: DbClient) {
  return {
    async findByTenant(tenantId: string): Promise<CustomerTier[]> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM customer_tiers WHERE tenant_id = $1 ORDER BY name ASC',
        [tenantId],
      );
      return result.rows.map(mapRow);
    },

    async findById(tenantId: string, id: string): Promise<CustomerTier | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM customer_tiers WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async findByName(tenantId: string, name: string, excludeId?: string): Promise<CustomerTier | null> {
      const values: unknown[] = [tenantId, name];
      let sql = 'SELECT * FROM customer_tiers WHERE tenant_id = $1 AND name = $2';
      if (excludeId) {
        values.push(excludeId);
        sql += ` AND id <> $${values.length}`;
      }
      const result = await db.query<Record<string, unknown>>(sql, values);
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async create(tenantId: string, dto: CreateTierDto): Promise<CustomerTier> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO customer_tiers (tenant_id, name, min_bimonthly_consumption, fixed_discount_percentage, markup_percentage, logistics_enabled)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          tenantId,
          dto.name,
          dto.minBimonthlyConsumption,
          dto.fixedDiscountPercentage,
          dto.markupPercentage ?? 0,
          dto.logisticsEnabled ?? false,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async update(tenantId: string, id: string, dto: Partial<UpdateTierDto>): Promise<CustomerTier | null> {
      const setClauses: string[] = [];
      const values: unknown[] = [tenantId, id];

      if (dto.name !== undefined) {
        values.push(dto.name);
        setClauses.push(`name = $${values.length}`);
      }
      if (dto.minBimonthlyConsumption !== undefined) {
        values.push(dto.minBimonthlyConsumption);
        setClauses.push(`min_bimonthly_consumption = $${values.length}`);
      }
      if (dto.fixedDiscountPercentage !== undefined) {
        values.push(dto.fixedDiscountPercentage);
        setClauses.push(`fixed_discount_percentage = $${values.length}`);
      }
      if (dto.markupPercentage !== undefined) {
        values.push(dto.markupPercentage);
        setClauses.push(`markup_percentage = $${values.length}`);
      }
      if (dto.logisticsEnabled !== undefined) {
        values.push(dto.logisticsEnabled);
        setClauses.push(`logistics_enabled = $${values.length}`);
      }

      if (setClauses.length === 0) return this.findById(tenantId, id);

      setClauses.push('updated_at = NOW()');

      const result = await db.query<Record<string, unknown>>(
        `UPDATE customer_tiers SET ${setClauses.join(', ')} WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        values,
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async delete(tenantId: string, id: string): Promise<boolean> {
      const result = await db.query<Record<string, unknown>>(
        'DELETE FROM customer_tiers WHERE tenant_id = $1 AND id = $2 RETURNING id',
        [tenantId, id],
      );
      return result.rows.length > 0;
    },

    async countByTenant(tenantId: string): Promise<number> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT COUNT(*) FROM customer_tiers WHERE tenant_id = $1',
        [tenantId],
      );
      return parseInt(result.rows[0]?.['count'] as string, 10);
    },

    async findByClientId(tenantId: string, clientId: string): Promise<CustomerTier | null> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT ct.* FROM customer_tiers ct
         JOIN external_clients ec ON ec.customer_tier_id = ct.id
         WHERE ec.tenant_id = $1 AND ec.id = $2`,
        [tenantId, clientId],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },
  };
}
