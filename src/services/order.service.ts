import { db } from '../config/index.js';
import { kanbanCardRepository } from '../repositories/kanban-card.repository.js';
import { inventoryItemRepository } from '../repositories/inventory-item.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import { clientRepository } from '../repositories/client.repository.js';
import { tierRepository } from '../repositories/tier.repository.js';
import { emailQueueService } from './email-queue.service.js';
import { composeOrderCreatedEmail } from './email-composer.js';
import { notificationService } from './notification.service.js';
import type { KanbanCard } from '../models/kanban-card.model.js';

function applyDiscount(price: number, discountPct: number): number {
  return Math.round(price * (1 - discountPct / 100) * 100) / 100;
}

function applyMarkup(cost: number, markupPct: number): number {
  return Math.round(cost * (1 + markupPct / 100) * 100) / 100;
}

function resolveUnitPrice(
  inv: { price: number; cost: number },
  tier: { fixedDiscountPercentage: number; markupPercentage: number } | null,
): { unitPrice: number; unitPriceAfterDiscount: number; appliedCost: number | null; appliedMarkup: number | null } {
  if (tier && tier.markupPercentage > 0 && inv.cost > 0) {
    const finalPrice = applyMarkup(inv.cost, tier.markupPercentage);
    return { unitPrice: inv.price, unitPriceAfterDiscount: finalPrice, appliedCost: inv.cost, appliedMarkup: tier.markupPercentage };
  }
  const discountPct = tier?.fixedDiscountPercentage ?? 0;
  return { unitPrice: inv.price, unitPriceAfterDiscount: applyDiscount(inv.price, discountPct), appliedCost: null, appliedMarkup: null };
}

export interface B2bOrderItem {
  sku: string;
  quantity: number;
}

export interface B2bOrderItemResult {
  sku: string;
  name: string;
  itemId: string;
  requestedQuantity: number;
  confirmedQuantity: number;
  isBlocked: boolean;
  unitPrice: number;
  unitPriceAfterDiscount: number;
}

export interface B2bOrderResult {
  orderId: string;
  orderNumber: string;
  items: Array<{
    sku: string;
    requestedQuantity: number;
    confirmedQuantity: number;
  }>;
}

export interface ConfirmQuoteItemInput {
  itemId: string;
  quantity: number;
}

export interface ConfirmQuoteAdjustment {
  name: string;
  requestedQuantity: number;
  confirmedQuantity: number;
}

export interface ConfirmQuoteResult {
  card: KanbanCard;
  adjustments: ConfirmQuoteAdjustment[];
}

const MAX_ORDER_RETRIES = 5;

export const orderService = {
  async createB2bOrder(
    tenantId: string,
    externalClientId: string,
    requestedItems: B2bOrderItem[],
    type: 'order' | 'quote' = 'order',
  ): Promise<B2bOrderResult> {
    for (let attempt = 0; attempt < MAX_ORDER_RETRIES; attempt++) {
      const client = await db.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        const cardRepo = kanbanCardRepository(client);
        const itemRepo = inventoryItemRepository(client);
        const auditRepo = auditLogRepository(client);
        const tierRepo = tierRepository(client);

        const clientTier = externalClientId
          ? await tierRepo.findByClientId(tenantId, externalClientId)
          : null;

        const resolvedItems: B2bOrderItemResult[] = [];
        let orderIsBlocked = false;

        if (type === 'quote') {
          // Cotización: resolver SKUs pero sin FIFO ni safe_threshold
          for (const req of requestedItems) {
            const inventoryItem = await itemRepo.findBySku(tenantId, req.sku);
            if (!inventoryItem || !inventoryItem.isActive) {
              throw Object.assign(
                new Error(`SKU no encontrado o inactivo: ${req.sku}`),
                { code: 'VALIDATION_ERROR', status: 400 },
              );
            }
            const { unitPrice, unitPriceAfterDiscount } = resolveUnitPrice(inventoryItem, clientTier);
            resolvedItems.push({
              sku: inventoryItem.sku,
              name: inventoryItem.name,
              itemId: inventoryItem.id,
              requestedQuantity: req.quantity,
              confirmedQuantity: req.quantity,
              isBlocked: false,
              unitPrice,
              unitPriceAfterDiscount,
            });
          }
        } else {
          for (const req of requestedItems) {
            const inventoryItem = await itemRepo.findBySku(tenantId, req.sku);
            if (!inventoryItem || !inventoryItem.isActive) {
              throw Object.assign(
                new Error(`SKU no encontrado o inactivo: ${req.sku}`),
                { code: 'VALIDATION_ERROR', status: 400 },
              );
            }

            // Suma del stock comprometido en pedidos activos (backlog/new/todo)
            const qAllocatedPending = await cardRepo.getAllocatedPendingQuantity(tenantId, inventoryItem.id);
            const sAvail = inventoryItem.quantity - qAllocatedPending;

            let confirmedQuantity: number;
            if (sAvail - req.quantity >= inventoryItem.safeThreshold) {
              confirmedQuantity = req.quantity;
            } else {
              confirmedQuantity = Math.max(0, sAvail - inventoryItem.safeThreshold);
            }

            const isBlocked = confirmedQuantity === 0;
            if (isBlocked) orderIsBlocked = true;

            const { unitPrice, unitPriceAfterDiscount } = resolveUnitPrice(inventoryItem, clientTier);
            resolvedItems.push({
              sku: inventoryItem.sku,
              name: inventoryItem.name,
              itemId: inventoryItem.id,
              requestedQuantity: req.quantity,
              confirmedQuantity,
              isBlocked,
              unitPrice,
              unitPriceAfterDiscount,
            });
          }
        }

        const maxNum = await cardRepo.getMaxOrderNumber(tenantId);
        const nextNum = maxNum + 1 + attempt;
        const orderNumber = `ORD-${String(nextNum).padStart(3, '0')}`;

        const kanbanItems = resolvedItems.map(i => ({
          itemId: i.itemId,
          name: i.name,
          quantity: i.confirmedQuantity,
          requestedQuantity: i.requestedQuantity,
          isBlocked: i.isBlocked,
          unitPrice: i.unitPrice,
          unitPriceAfterDiscount: i.unitPriceAfterDiscount,
        }));

        const card = await cardRepo.insert(tenantId, {
          externalClientId,
          status: 'backlog',
          origin: 'api',
          type,
          isBlocked: orderIsBlocked,
          items: kanbanItems,
          orderNumber,
        });

        const clientRecord = externalClientId
          ? await clientRepository(client).findById(tenantId, externalClientId)
          : null;
        const clientName = clientRecord?.name ?? '';

        await auditRepo.insert(tenantId, {
          actorId: externalClientId,
          action: 'kanban_card_created',
          payload: {
            cardId: card.id,
            orderNumber: card.orderNumber,
            itemCount: card.items.length,
            origin: 'api',
            isBlocked: orderIsBlocked,
          },
        });

        await client.query('COMMIT');

        if (type === 'order' && orderIsBlocked) {
          void notificationService.notifyBlockedOrderAsync(tenantId, card, clientName);
        }

        if (type === 'order') {
          enqueueOrderCreatedEmailAsync(tenantId, externalClientId, card.id, card.orderNumber, resolvedItems);
        }

        return {
          orderId: card.id,
          orderNumber: card.orderNumber,
          items: resolvedItems.map(i => ({
            sku: i.sku,
            requestedQuantity: i.requestedQuantity,
            confirmedQuantity: i.confirmedQuantity,
          })),
        };
      } catch (e: unknown) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        const pg = e as { code?: string; constraint?: string };
        if (
          (pg.code === '40001' || (pg.code === '23505' && pg.constraint === 'idx_kanban_cards_tenant_order_number')) &&
          attempt < MAX_ORDER_RETRIES - 1
        ) {
          await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
          continue;
        }
        throw e;
      } finally {
        client.release();
      }
    }
    throw Object.assign(
      new Error('No se pudo generar el pedido. Intenta de nuevo.'),
      { code: 'ORDER_NUMBER_CONFLICT', status: 409 },
    );
  },

  async getB2bOrder(
    tenantId: string,
    externalClientId: string,
    orderId: string,
  ): Promise<KanbanCard> {
    const cardRepo = kanbanCardRepository(db);
    const card = await cardRepo.findByIdAndClient(tenantId, orderId, externalClientId);
    if (!card) {
      throw Object.assign(
        new Error('Pedido no encontrado.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    return card;
  },

  async confirmQuote(
    tenantId: string,
    actorId: string,
    cardId: string,
    items: ConfirmQuoteItemInput[],
  ): Promise<ConfirmQuoteResult> {
    for (let attempt = 0; attempt < MAX_ORDER_RETRIES; attempt++) {
      const client = await db.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        const cardRepo = kanbanCardRepository(client);
        const itemRepo = inventoryItemRepository(client);
        const auditRepo = auditLogRepository(client);
        const tierRepo = tierRepository(client);

        const card = await cardRepo.getById(tenantId, cardId);
        if (!card) {
          throw Object.assign(new Error('Tarjeta no encontrada.'), { code: 'NOT_FOUND', status: 404 });
        }
        if (card.type !== 'quote' || card.status !== 'backlog') {
          throw Object.assign(
            new Error('La tarjeta no es una cotización pendiente.'),
            { code: 'VALIDATION_ERROR', status: 400 },
          );
        }

        const clientTier = card.externalClientId
          ? await tierRepo.findByClientId(tenantId, card.externalClientId)
          : null;

        const adjustments: ConfirmQuoteAdjustment[] = [];
        let orderIsBlocked = false;
        const resolvedItems: Array<{ itemId: string; name: string; quantity: number; requestedQuantity: number; isBlocked: boolean; unitPrice: number; unitPriceAfterDiscount: number }> = [];

        for (const reqItem of items) {
          const inventoryItem = await itemRepo.findById(tenantId, reqItem.itemId);
          if (!inventoryItem || !inventoryItem.isActive) {
            throw Object.assign(
              new Error(`Artículo no encontrado o inactivo: ${reqItem.itemId}`),
              { code: 'VALIDATION_ERROR', status: 400 },
            );
          }

          const qAllocatedPending = await cardRepo.getAllocatedPendingQuantity(tenantId, inventoryItem.id);
          const sAvail = inventoryItem.quantity - qAllocatedPending;

          let confirmedQuantity: number;
          if (sAvail - reqItem.quantity >= inventoryItem.safeThreshold) {
            confirmedQuantity = reqItem.quantity;
          } else {
            confirmedQuantity = Math.max(0, sAvail - inventoryItem.safeThreshold);
          }

          const isBlocked = confirmedQuantity === 0;
          if (isBlocked) orderIsBlocked = true;

          if (confirmedQuantity !== reqItem.quantity) {
            adjustments.push({
              name: inventoryItem.name,
              requestedQuantity: reqItem.quantity,
              confirmedQuantity,
            });
          }

          const { unitPrice, unitPriceAfterDiscount } = resolveUnitPrice(inventoryItem, clientTier);
          resolvedItems.push({
            itemId: inventoryItem.id,
            name: inventoryItem.name,
            quantity: confirmedQuantity,
            requestedQuantity: reqItem.quantity,
            isBlocked,
            unitPrice,
            unitPriceAfterDiscount,
          });
        }

        const updatedCard = await cardRepo.updateQuoteToOrder(tenantId, cardId, resolvedItems, orderIsBlocked);
        if (!updatedCard) {
          throw Object.assign(new Error('No se pudo convertir la cotización.'), { code: 'NOT_FOUND', status: 404 });
        }

        await auditRepo.insert(tenantId, {
          actorId,
          action: 'quote_confirmed',
          payload: {
            cardId,
            orderNumber: card.orderNumber,
            adjustedItems: adjustments,
          },
        });

        await client.query('COMMIT');
        return { card: updatedCard, adjustments };
      } catch (e: unknown) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        const pg = e as { code?: string };
        if (pg.code === '40001' && attempt < MAX_ORDER_RETRIES - 1) {
          await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
          continue;
        }
        throw e;
      } finally {
        client.release();
      }
    }
    throw Object.assign(
      new Error('Error de concurrencia al confirmar la cotización. Intenta de nuevo.'),
      { code: 'SERIALIZATION_FAILURE', status: 503 },
    );
  },

  async rejectQuote(
    tenantId: string,
    actorId: string,
    cardId: string,
  ): Promise<KanbanCard> {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const cardRepo = kanbanCardRepository(client);
      const auditRepo = auditLogRepository(client);

      const card = await cardRepo.getById(tenantId, cardId);
      if (!card) {
        throw Object.assign(new Error('Tarjeta no encontrada.'), { code: 'NOT_FOUND', status: 404 });
      }
      if (card.type !== 'quote' || card.status !== 'backlog') {
        throw Object.assign(
          new Error('La tarjeta no es una cotización pendiente.'),
          { code: 'VALIDATION_ERROR', status: 400 },
        );
      }

      const updated = await cardRepo.updateStatus(tenantId, cardId, 'canceled');
      if (!updated) {
        throw Object.assign(new Error('No se pudo rechazar la cotización.'), { code: 'NOT_FOUND', status: 404 });
      }

      await auditRepo.insert(tenantId, {
        actorId,
        action: 'quote_rejected',
        payload: { cardId, orderNumber: card.orderNumber },
      });

      await client.query('COMMIT');
      return updated;
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    } finally {
      client.release();
    }
  },
};


async function enqueueOrderCreatedEmailAsync(
  tenantId: string,
  externalClientId: string,
  orderId: string,
  orderNumber: string,
  resolvedItems: B2bOrderItemResult[],
): Promise<void> {
  try {
    const email = await clientRepository(db).findEmailById(tenantId, externalClientId);
    if (!email) {
      console.warn(JSON.stringify({ level: 'warn', message: 'No email configured for external client', clientId: externalClientId }));
      return;
    }
    const tenantResult = await db.query<Record<string, unknown>>(
      'SELECT name FROM tenants WHERE id = $1',
      [tenantId],
    );
    const tenantName = (tenantResult.rows[0]?.['name'] as string | undefined) ?? tenantId;
    const items = resolvedItems.map(i => ({
      name: i.name,
      quantity: i.confirmedQuantity,
      requestedQuantity: i.requestedQuantity,
      unitPriceAfterDiscount: i.unitPriceAfterDiscount,
    }));
    const { subject, body } = composeOrderCreatedEmail(orderNumber, tenantName, items);
    await emailQueueService.enqueueEmail({ tenantId, to: email, subject, body, orderId });
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', message: 'Email enqueue failed', tenantId, error: String(err) }));
  }
}
