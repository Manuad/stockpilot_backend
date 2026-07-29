import type { DbClient } from './base.repository.js';
import type { InventoryItem, AlertStatus } from '../models/inventory-item.model.js';

export interface ImportItemDto {
  sku: string;
  name: string;
  description?: string | undefined;
  quantity: number;
  warningThreshold: number;
  criticalThreshold: number;
  safeThreshold: number;
  price?: number | undefined;
  cost?: number | undefined;
}

function mapRow(row: Record<string, unknown>): InventoryItem {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    sku: row['sku'] as string,
    name: row['name'] as string,
    unit: (row['unit'] as string | null) ?? 'caja',
    price: parseFloat((row['price'] as string | number | null | undefined) as string) || 0,
    cost: parseFloat((row['cost'] as string | number | null | undefined) as string) || 0,
    quantity: row['quantity'] as number,
    committedQuantity: (row['committed_quantity'] as number) ?? 0,
    warningThreshold: row['warning_threshold'] as number,
    criticalThreshold: row['critical_threshold'] as number,
    safeThreshold: row['safe_threshold'] as number,
    isActive: row['is_active'] as boolean,
    alertStatus: (row['alert_status'] as AlertStatus) ?? null,
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
    ...(typeof row['description'] === 'string' ? { description: row['description'] } : {}),
  };
}

export function importRepository(db: DbClient) {
  return {
    async upsertBySku(
      tenantId: string,
      dto: ImportItemDto,
    ): Promise<{ item: InventoryItem; created: boolean }> {
      const hasPrice = typeof dto.price === 'number';
      const hasCost = typeof dto.cost === 'number';

      const params: unknown[] = [
        tenantId,         // $1
        dto.sku,          // $2
        dto.name,         // $3
        dto.description ?? null, // $4
        dto.quantity,     // $5
        dto.warningThreshold,    // $6
        dto.criticalThreshold,   // $7
        dto.safeThreshold,       // $8
      ];

      const extraCols: string[] = [];
      const extraVals: string[] = [];
      const updateClauses: string[] = [];

      if (hasPrice) {
        params.push(dto.price);
        const n = params.length;
        extraCols.push('price');
        extraVals.push(`$${n}`);
        updateClauses.push('price = EXCLUDED.price');
      }
      if (hasCost) {
        params.push(dto.cost);
        const n = params.length;
        extraCols.push('cost');
        extraVals.push(`$${n}`);
        updateClauses.push('cost = EXCLUDED.cost');
      }

      const insertCols = extraCols.length ? `, ${extraCols.join(', ')}` : '';
      const insertVals = extraVals.length ? `, ${extraVals.join(', ')}` : '';
      const updateExtra = updateClauses.length ? `, ${updateClauses.join(', ')}` : '';

      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO inventory_items
           (tenant_id, sku, name, description, quantity, warning_threshold, critical_threshold, safe_threshold${insertCols})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8${insertVals})
         ON CONFLICT (tenant_id, sku)
         DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           quantity = EXCLUDED.quantity,
           warning_threshold = EXCLUDED.warning_threshold,
           critical_threshold = EXCLUDED.critical_threshold,
           safe_threshold = EXCLUDED.safe_threshold${updateExtra},
           updated_at = NOW()
         RETURNING *, (xmax = 0) AS was_inserted`,
        params,
      );
      const row = result.rows[0];
      if (!row) throw new Error('Upsert did not return a row');
      const created = row['was_inserted'] === true;
      return { item: mapRow(row), created };
    },

    async findSkusByTenant(tenantId: string, skus: string[]): Promise<Set<string>> {
      if (skus.length === 0) return new Set();
      const placeholders = skus.map((_, i) => `$${i + 2}`).join(', ');
      const result = await db.query<Record<string, unknown>>(
        `SELECT sku FROM inventory_items WHERE tenant_id = $1 AND sku = ANY(ARRAY[${placeholders}])`,
        [tenantId, ...skus],
      );
      return new Set(result.rows.map(r => r['sku'] as string));
    },
  };
}
