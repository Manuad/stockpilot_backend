import type { DbClient } from './base.repository.js';
import type { StockEntryResultItem } from '../models/stock-entry.model.js';

export function stockEntryRepository(db: DbClient) {
  return {
    async incrementStock(
      tenantId: string,
      itemId: string,
      delta: number,
    ): Promise<StockEntryResultItem | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE inventory_items
         SET quantity = quantity + $3, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, sku, name,
                   quantity - $3 AS previous_qty,
                   $3::int        AS delta,
                   quantity       AS new_qty`,
        [tenantId, itemId, delta],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        itemId: row['id'] as string,
        sku: row['sku'] as string,
        name: row['name'] as string,
        previousQty: row['previous_qty'] as number,
        delta: row['delta'] as number,
        newQty: row['new_qty'] as number,
      };
    },

    async decrementStock(
      tenantId: string,
      itemId: string,
      delta: number,
    ): Promise<{ id: string; name: string; previousQty: number; newQty: number } | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE inventory_items
         SET quantity = quantity - $3, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2 AND quantity >= $3
         RETURNING id, name,
                   quantity + $3 AS previous_qty,
                   quantity      AS new_qty`,
        [tenantId, itemId, delta],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: row['id'] as string,
        name: row['name'] as string,
        previousQty: row['previous_qty'] as number,
        newQty: row['new_qty'] as number,
      };
    },
  };
}
