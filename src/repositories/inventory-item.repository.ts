import type { DbClient } from './base.repository.js';
import type { InventoryItem, CreateInventoryItemDto, UpdateInventoryItemDto, InventoryListParams, AlertStatus } from '../models/inventory-item.model.js';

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

export function inventoryItemRepository(db: DbClient) {
  return {
    async findAll(tenantId: string, params: InventoryListParams): Promise<{ items: InventoryItem[]; total: number }> {
      const page = params.page ?? 1;
      const limit = params.limit ?? 20;
      const offset = (page - 1) * limit;
      let whereClause = 'WHERE tenant_id = $1';
      const values: unknown[] = [tenantId];
      if (params.q) {
        values.push(`%${params.q}%`);
        whereClause += ` AND (name ILIKE $${values.length} OR sku ILIKE $${values.length})`;
      }
      const countResult = await db.query<Record<string, unknown>>(
        `SELECT COUNT(*) FROM inventory_items ${whereClause}`,
        values,
      );
      const total = parseInt(countResult.rows[0]?.['count'] as string, 10);
      values.push(limit, offset);
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM inventory_items ${whereClause} ORDER BY name ASC LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );
      return { items: result.rows.map(mapRow), total };
    },

    async findById(tenantId: string, id: string): Promise<InventoryItem | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM inventory_items WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async findBySku(tenantId: string, sku: string): Promise<InventoryItem | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM inventory_items WHERE tenant_id = $1 AND sku = $2',
        [tenantId, sku],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async create(tenantId: string, dto: CreateInventoryItemDto): Promise<InventoryItem> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO inventory_items (tenant_id, sku, name, description, price, cost, quantity, warning_threshold, critical_threshold, safe_threshold)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          tenantId,
          dto.sku,
          dto.name,
          dto.description ?? null,
          dto.price ?? 0,
          dto.cost ?? 0,
          dto.quantity ?? 0,
          dto.warningThreshold,
          dto.criticalThreshold,
          dto.safeThreshold,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async incrementCommitted(tenantId: string, itemId: string, delta: number): Promise<void> {
      await db.query(
        `UPDATE inventory_items
         SET committed_quantity = committed_quantity + $3, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, itemId, delta],
      );
    },

    async decrementCommitted(tenantId: string, itemId: string, delta: number): Promise<boolean> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE inventory_items
         SET committed_quantity = committed_quantity - $3, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2 AND committed_quantity >= $3
         RETURNING id`,
        [tenantId, itemId, delta],
      );
      return result.rows.length > 0;
    },

    async update(tenantId: string, id: string, dto: Partial<UpdateInventoryItemDto>): Promise<InventoryItem | null> {
      const setClauses: string[] = [];
      const values: unknown[] = [tenantId, id];

      if (dto.name !== undefined) {
        values.push(dto.name);
        setClauses.push(`name = $${values.length}`);
      }
      if (dto.description !== undefined) {
        values.push(dto.description);
        setClauses.push(`description = $${values.length}`);
      }
      if (dto.price !== undefined) {
        values.push(dto.price);
        setClauses.push(`price = $${values.length}`);
      }
      if (dto.cost !== undefined) {
        values.push(dto.cost);
        setClauses.push(`cost = $${values.length}`);
      }
      if (dto.warningThreshold !== undefined) {
        values.push(dto.warningThreshold);
        setClauses.push(`warning_threshold = $${values.length}`);
      }
      if (dto.criticalThreshold !== undefined) {
        values.push(dto.criticalThreshold);
        setClauses.push(`critical_threshold = $${values.length}`);
      }
      if (dto.safeThreshold !== undefined) {
        values.push(dto.safeThreshold);
        setClauses.push(`safe_threshold = $${values.length}`);
      }
      if (dto.isActive !== undefined) {
        values.push(dto.isActive);
        setClauses.push(`is_active = $${values.length}`);
      }

      if (setClauses.length === 0) return this.findById(tenantId, id);

      setClauses.push('updated_at = NOW()');

      const result = await db.query<Record<string, unknown>>(
        `UPDATE inventory_items SET ${setClauses.join(', ')} WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        values,
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },
  };
}
