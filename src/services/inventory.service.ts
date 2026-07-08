import { db } from '../config/index.js';
import { inventoryItemRepository } from '../repositories/inventory-item.repository.js';
import { stockEntryRepository } from '../repositories/stock-entry.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import { evaluateAlertStatus, applyAlertStatus, enqueueCriticalAlertEmailAsync } from './alert.service.js';
import type { CreateInventoryItemDto, UpdateInventoryItemDto, InventoryListParams } from '../models/inventory-item.model.js';
import type { CreateStockEntryDto, StockEntryResult } from '../models/stock-entry.model.js';

export async function listInventoryItems(tenantId: string, params: InventoryListParams) {
  const repo = inventoryItemRepository(db);
  return repo.findAll(tenantId, params);
}

export async function getInventoryItemById(tenantId: string, id: string) {
  const repo = inventoryItemRepository(db);
  const item = await repo.findById(tenantId, id);
  if (!item) {
    throw Object.assign(new Error('No se encontró el artículo solicitado.'), { code: 'NOT_FOUND', status: 404 });
  }
  return item;
}

export async function createInventoryItem(tenantId: string, actorId: string, dto: CreateInventoryItemDto) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const repo = inventoryItemRepository(client);
    const auditRepo = auditLogRepository(client);

    const existing = await repo.findBySku(tenantId, dto.sku);
    if (existing) {
      await client.query('ROLLBACK');
      throw Object.assign(
        new Error('Ya existe un artículo con este SKU en el catálogo.'),
        { code: 'SKU_DUPLICATE', status: 409 },
      );
    }

    const item = await repo.create(tenantId, dto);
    await auditRepo.insert(tenantId, {
      actorId,
      action: 'inventory_item_created',
      payload: { itemId: item.id, sku: item.sku, name: item.name },
    });
    await client.query('COMMIT');
    return item;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function updateInventoryItem(tenantId: string, actorId: string, id: string, dto: UpdateInventoryItemDto) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const repo = inventoryItemRepository(client);
    const auditRepo = auditLogRepository(client);

    const existing = await repo.findById(tenantId, id);
    if (!existing) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('No se encontró el artículo solicitado.'), { code: 'NOT_FOUND', status: 404 });
    }

    const item = await repo.update(tenantId, id, dto);
    if (!item) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('No se encontró el artículo solicitado.'), { code: 'NOT_FOUND', status: 404 });
    }

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'inventory_item_updated',
      payload: { itemId: id, changedFields: Object.keys(dto) },
    });
    await client.query('COMMIT');
    return item;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function deactivateInventoryItem(tenantId: string, actorId: string, id: string) {
  return updateInventoryItem(tenantId, actorId, id, { isActive: false });
}

export async function registerStockEntry(
  tenantId: string,
  actorId: string,
  dto: CreateStockEntryDto,
): Promise<StockEntryResult> {
  const MAX_RETRIES = 3;
  let attempt = 0;

  while (attempt < MAX_RETRIES) {
    const client = await db.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const itemRepo = inventoryItemRepository(client);
      const entryRepo = stockEntryRepository(client);
      const auditRepo = auditLogRepository(client);

      const resultItems = [];
      for (const { itemId, quantity } of dto.items) {
        const existing = await itemRepo.findById(tenantId, itemId);
        if (!existing) {
          await client.query('ROLLBACK');
          throw Object.assign(
            new Error('Uno de los artículos seleccionados no está disponible.'),
            { code: 'ITEM_NOT_FOUND', status: 404 },
          );
        }
        const updated = await entryRepo.incrementStock(tenantId, itemId, quantity);
        if (!updated) {
          await client.query('ROLLBACK');
          throw Object.assign(
            new Error('Uno de los artículos seleccionados no está disponible.'),
            { code: 'ITEM_NOT_FOUND', status: 404 },
          );
        }

        const newAlertStatus = evaluateAlertStatus(
          updated.newQty,
          existing.warningThreshold,
          existing.criticalThreshold,
        );
        if (newAlertStatus !== existing.alertStatus) {
          await applyAlertStatus(client, tenantId, itemId, newAlertStatus);
          if (newAlertStatus === 'critical') {
            enqueueCriticalAlertEmailAsync(tenantId, itemId, existing.name, existing.sku, updated.newQty, existing.criticalThreshold);
          }
        }

        resultItems.push(updated);
      }

      const auditEntry = await auditRepo.insert(tenantId, {
        actorId,
        action: 'stock_entry',
        payload: {
          items: resultItems.map(i => ({
            itemId: i.itemId,
            sku: i.sku,
            previousQty: i.previousQty,
            delta: i.delta,
            newQty: i.newQty,
          })),
        },
      });

      await client.query('COMMIT');
      return { entryId: auditEntry.id, items: resultItems };
    } catch (e: unknown) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      const pg = e as { code?: string };
      if (pg.code === '40001' && attempt < MAX_RETRIES - 1) {
        attempt++;
        await new Promise(resolve => setTimeout(resolve, 50 * attempt));
        continue;
      }
      throw e;
    } finally {
      client.release();
    }
  }
  throw Object.assign(new Error('Error de concurrencia. Intenta de nuevo.'), { code: 'SERIALIZATION_FAILURE', status: 503 });
}
