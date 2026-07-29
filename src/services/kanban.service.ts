import { db } from '../config/index.js';
import type { DbClient } from '../repositories/base.repository.js';
import { kanbanCardRepository } from '../repositories/kanban-card.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import { stockEntryRepository } from '../repositories/stock-entry.repository.js';
import { inventoryItemRepository } from '../repositories/inventory-item.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { notificationRepository } from '../repositories/notification.repository.js';
import { clientRepository } from '../repositories/client.repository.js';
import { tierRepository } from '../repositories/tier.repository.js';
import { kanbanPolicyRepository } from '../repositories/kanban-policy.repository.js';
import { evaluateAlertStatus, applyAlertStatus, enqueueCriticalAlertEmailAsync } from './alert.service.js';
import { emailQueueService } from './email-queue.service.js';
import { composeStatusChangedEmail, composeQuoteEmail } from './email-composer.js';
import { recalculateBimonthlyConsumption, checkAndCreateSuggestion } from './bimonthly-tier.service.js';
import type { KanbanCard, KanbanCardCompact, KanbanCardDetail, KanbanCardItem, KanbanStatus } from '../models/kanban-card.model.js';
import { buildRemisionHtml } from '../utils/remision-html.js';
import type { RemisionData } from '../utils/remision-html.js';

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

const ALL_STATUSES = ['backlog', 'new', 'todo', 'awaiting_restock', 'done', 'canceled'] as const;
const MAX_ORDER_RETRIES = 5;

export interface CreateKanbanCardInput {
  items: KanbanCardItem[];
  externalClientId?: string | null;
  deliveryAddressId?: string | null;
  logisticsType?: 'client' | 'tenant';
  shippingCost?: number | null;
  type?: 'order' | 'quote';
  actorRole?: string;
  manualItemPrices?: Record<string, number> | undefined;
}

export const kanbanService = {
  async listCards(
    tenantId: string,
    statuses?: string[],
    assignedUserId?: string,
  ): Promise<Record<string, KanbanCardCompact[]>> {
    const repo = kanbanCardRepository(db);
    const targetStatuses = statuses && statuses.length > 0 ? statuses : [...ALL_STATUSES];
    const cards = await repo.listByTenantAndStatus(tenantId, targetStatuses, assignedUserId);

    const grouped: Record<string, KanbanCardCompact[]> = {};
    for (const s of targetStatuses) {
      grouped[s] = [];
    }
    for (const card of cards) {
      if (grouped[card.status]) {
        grouped[card.status]!.push(card);
      }
    }

    // Evaluación lazy de alertas de tiempo vencido (CA-5)
    void evaluateTimeAlertsAsync(tenantId, cards);

    return grouped;
  },

  async getCard(tenantId: string, cardId: string): Promise<KanbanCardDetail> {
    const repo = kanbanCardRepository(db);
    const card = await repo.getDetailById(tenantId, cardId);
    if (!card) {
      throw Object.assign(
        new Error('No se encontró la tarjeta solicitada.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    const historyResult = await db.query<Record<string, unknown>>(
      `SELECT al.created_at, al.action, al.payload, u.email AS actor_email
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.actor_id AND u.tenant_id = al.tenant_id
       WHERE al.tenant_id = $1
         AND al.action IN ('kanban_card_created', 'card_status_changed', 'quote_confirmed', 'quote_rejected')
         AND al.payload->>'cardId' = $2
       ORDER BY al.created_at ASC`,
      [tenantId, cardId],
    );
    const history = historyResult.rows.map(row => ({
      createdAt: row['created_at'] as Date,
      action: row['action'] as string,
      payload: row['payload'] as Record<string, unknown>,
      actorEmail: (row['actor_email'] as string | null) ?? null,
    }));
    return { ...card, history };
  },

  async getColumnCounts(tenantId: string): Promise<Record<string, number>> {
    const repo = kanbanCardRepository(db);
    const counts = await repo.countByStatus(tenantId);
    const result: Record<string, number> = {};
    for (const s of ALL_STATUSES) {
      result[s] = counts[s] ?? 0;
    }
    return result;
  },

  async createCard(
    tenantId: string,
    actorId: string,
    input: CreateKanbanCardInput,
  ): Promise<KanbanCard> {
    if (!input.items || input.items.length === 0) {
      throw Object.assign(
        new Error('Se requiere al menos un artículo en la tarjeta.'),
        { code: 'VALIDATION_ERROR', status: 400 },
      );
    }

    for (let attempt = 0; attempt < MAX_ORDER_RETRIES; attempt++) {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const repo = kanbanCardRepository(client);
        const auditRepo = auditLogRepository(client);
        const itemRepo = inventoryItemRepository(client);
        const tierRepo = tierRepository(client);

        const clientTier = input.externalClientId
          ? await tierRepo.findByClientId(tenantId, input.externalClientId)
          : null;

        // Validación de item price override: solo super_admin puede enviar precios manuales
        if (input.manualItemPrices && Object.keys(input.manualItemPrices).length > 0) {
          if (input.actorRole !== 'super_admin') {
            await client.query('ROLLBACK');
            throw Object.assign(
              new Error('Solo el Dueño puede modificar precios de productos de forma arbitraria.'),
              { code: 'PRICE_OVERRIDE_DENIED', status: 403 },
            );
          }
        }

        // Validación de consumo bimestral insuficiente: solo super_admin puede forzar
        if (input.externalClientId && clientTier && clientTier.minBimonthlyConsumption > 0) {
          const clientRepo = clientRepository(client);
          const clientRecord = await clientRepo.findById(tenantId, input.externalClientId);
          if (clientRecord && clientRecord.bimonthlyConsumption < clientTier.minBimonthlyConsumption) {
            if (input.actorRole !== 'super_admin') {
              await client.query('ROLLBACK');
              throw Object.assign(
                new Error('Permisos insuficientes para forzar precios de un nivel superior al consumo calificado.'),
                { code: 'INSUFFICIENT_CONSUMPTION_OVERRIDE_DENIED', status: 403 },
              );
            }
          }
        }

        const enrichedItems: KanbanCardItem[] = await Promise.all(
          input.items.map(async (item) => {
            const itemId = (item as { itemId?: string }).itemId;
            if (!itemId) return item;
            const inv = await itemRepo.findById(tenantId, itemId);
            if (!inv) return item;
            const { unitPrice, unitPriceAfterDiscount, appliedCost, appliedMarkup } = resolveUnitPrice(inv, clientTier);
            // Si super_admin envía precio manual, usarlo
            const manualPrice = itemId ? input.manualItemPrices?.[itemId] : undefined;
            return {
              ...item,
              sku: inv.sku,
              unit: inv.unit ?? 'caja',
              unitPrice,
              unitPriceAfterDiscount: manualPrice !== undefined ? manualPrice : unitPriceAfterDiscount,
              ...(appliedCost !== null ? { appliedCost, appliedMarkup } : {}),
            };
          }),
        );

        const cardType = input.type ?? 'order';
        const isQuote = cardType === 'quote';

        let orderNumber: string;
        if (isQuote) {
          const maxNum = await repo.getMaxCotNumber(tenantId);
          const nextNum = maxNum + 1 + attempt;
          orderNumber = `COT-${String(nextNum).padStart(3, '0')}`;
        } else {
          const maxNum = await repo.getMaxOrderNumber(tenantId);
          const nextNum = maxNum + 1 + attempt;
          orderNumber = `ORD-${String(nextNum).padStart(3, '0')}`;
        }

        const card = await repo.insert(tenantId, {
          items: enrichedItems,
          externalClientId: input.externalClientId ?? null,
          status: isQuote ? 'backlog' : 'new',
          origin: 'manual',
          type: cardType,
          isBlocked: false,
          orderNumber,
          deliveryAddressId: input.deliveryAddressId ?? null,
          logisticsType: input.logisticsType ?? 'client',
          shippingCost: input.shippingCost ?? null,
        });

        if (!isQuote) {
          for (const item of input.items) {
            const itemId = (item as { itemId?: string }).itemId;
            if (itemId) {
              await itemRepo.incrementCommitted(tenantId, itemId, item.quantity);
            }
          }
        }

        await auditRepo.insert(tenantId, {
          actorId,
          action: 'kanban_card_created',
          payload: {
            cardId: card.id,
            orderNumber: card.orderNumber,
            itemCount: card.items.length,
            origin: 'manual',
            type: cardType,
          },
        });

        // Audit: consumo insuficiente forzado por super_admin
        if (input.actorRole === 'super_admin' && input.externalClientId && clientTier && clientTier.minBimonthlyConsumption > 0) {
          const clientRepo = clientRepository(client);
          const clientRecord = await clientRepo.findById(tenantId, input.externalClientId);
          if (clientRecord && clientRecord.bimonthlyConsumption < clientTier.minBimonthlyConsumption) {
            await auditRepo.insert(tenantId, {
              actorId,
              action: 'tier_consumption_override',
              payload: {
                cardId: card.id,
                orderNumber: card.orderNumber,
                clientId: input.externalClientId,
                tierId: clientTier.id,
                tierName: clientTier.name,
                requiredConsumption: clientTier.minBimonthlyConsumption,
                actualConsumption: clientRecord.bimonthlyConsumption,
              },
            });
          }
        }

        // Audit: override de precio por super_admin
        if (input.actorRole === 'super_admin' && input.manualItemPrices && Object.keys(input.manualItemPrices).length > 0) {
          await auditRepo.insert(tenantId, {
            actorId,
            action: 'item_price_override_applied',
            payload: {
              cardId: card.id,
              orderNumber: card.orderNumber,
              overriddenPrices: input.manualItemPrices,
            },
          });
        }

        await client.query('COMMIT');
        return card;
      } catch (e: unknown) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        const pg = e as { code?: string; constraint?: string };
        if (pg.code === '23505' && pg.constraint === 'idx_kanban_cards_tenant_order_number' && attempt < MAX_ORDER_RETRIES - 1) {
          await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
          continue;
        }
        throw e;
      } finally {
        client.release();
      }
    }
    throw Object.assign(
      new Error('No se pudo generar un número de pedido único. Intenta de nuevo.'),
      { code: 'ORDER_NUMBER_CONFLICT', status: 409 },
    );
  },

  async assignCard(
    tenantId: string,
    actorId: string,
    cardId: string,
    assignedUserId: string | null,
  ): Promise<KanbanCard> {
    if (assignedUserId !== null) {
      const user = await userRepository(db).findById(tenantId, assignedUserId);
      if (!user) {
        throw Object.assign(
          new Error('El usuario asignado no existe o no pertenece a este tenant.'),
          { code: 'VALIDATION_ERROR', status: 400 },
        );
      }
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const cardRepo = kanbanCardRepository(client);
      const auditRepo = auditLogRepository(client);

      const card = await cardRepo.getById(tenantId, cardId);
      if (!card) {
        await client.query('ROLLBACK');
        throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
      }

      const updated = await cardRepo.updateAssignment(tenantId, cardId, assignedUserId);
      if (!updated) {
        await client.query('ROLLBACK');
        throw Object.assign(new Error('No se encontró la tarjeta.'), { code: 'NOT_FOUND', status: 404 });
      }

      const action = assignedUserId ? 'card_assigned' : 'card_unassigned';
      await auditRepo.insert(tenantId, {
        actorId,
        action,
        payload: { cardId, orderNumber: card.orderNumber, assignedUserId },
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

  async moveCard(
    tenantId: string,
    actorId: string,
    actorRole: string,
    cardId: string,
    targetStatus: KanbanStatus,
  ): Promise<KanbanCard> {
    const VALID_TRANSITIONS: Record<KanbanStatus, KanbanStatus[]> = {
      backlog: ['new', 'canceled'],
      new: ['todo', 'canceled'],
      todo: ['done', 'awaiting_restock', 'canceled'],
      awaiting_restock: ['todo', 'done', 'canceled'],
      done: ['canceled'],
      canceled: [],
    };
    const CANCEL_ONLY_ROLES = ['admin', 'super_admin', 'godmode'];

    const cardRepo = kanbanCardRepository(db);
    const card = await cardRepo.getById(tenantId, cardId);
    if (!card) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }

    const allowed = VALID_TRANSITIONS[card.status] ?? [];
    if (!allowed.includes(targetStatus)) {
      throw Object.assign(
        new Error(`Transición de estado inválida: ${card.status} → ${targetStatus}`),
        { code: 'INVALID_TRANSITION', status: 422 },
      );
    }

    if (targetStatus === 'canceled' && !CANCEL_ONLY_ROLES.includes(actorRole)) {
      throw Object.assign(
        new Error('Permisos insuficientes para cancelar tarjetas.'),
        { code: 'FORBIDDEN', status: 403 },
      );
    }

    // Bloqueo por costo de envío pendiente (logística propia del tenant)
    const BLOCKED_BY_SHIPPING: KanbanStatus[] = ['todo', 'done'];
    if (
      BLOCKED_BY_SHIPPING.includes(targetStatus) &&
      card.logisticsType === 'tenant' &&
      card.shippingCost == null
    ) {
      throw Object.assign(
        new Error('Debes ingresar el costo de envío antes de avanzar este pedido.'),
        { code: 'SHIPPING_COST_PENDING', status: 409 },
      );
    }

    if (targetStatus === 'done') {
      const MAX_RETRIES = 3;
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        const client = await db.connect();
        try {
          await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const repo = kanbanCardRepository(client);
          const stockRepo = stockEntryRepository(client);
          const itemRepo = inventoryItemRepository(client);
          const auditRepo = auditLogRepository(client);

          const insufficientItems: { name: string; requested: number; available: number; committed: number }[] = [];

          for (const item of card.items) {
            const itemId = (item as { itemId?: string }).itemId;
            if (!itemId) continue;

            const existing = await itemRepo.findById(tenantId, itemId);
            if (!existing) {
              insufficientItems.push({ name: item.name, requested: item.quantity, available: 0, committed: 0 });
              continue;
            }

            const decremented = await stockRepo.decrementStock(tenantId, itemId, item.quantity);
            if (!decremented) {
              const committed = existing.committedQuantity ?? 0;
              insufficientItems.push({ name: item.name, requested: item.quantity, available: existing.quantity - committed, committed });
              continue;
            }

            // Liberar committed_quantity al confirmar el descuento físico
            await itemRepo.decrementCommitted(tenantId, itemId, item.quantity);

            const newAlertStatus = evaluateAlertStatus(
              decremented.newQty,
              existing.warningThreshold,
              existing.criticalThreshold,
            );
            if (newAlertStatus !== existing.alertStatus) {
              await applyAlertStatus(client, tenantId, itemId, newAlertStatus);
              if (newAlertStatus === 'critical') {
                enqueueCriticalAlertEmailAsync(tenantId, itemId, existing.name, existing.sku, decremented.newQty, existing.criticalThreshold);
              }
            }
          }

          if (insufficientItems.length > 0) {
            await client.query('ROLLBACK');
            throw Object.assign(
              new Error('Stock insuficiente para completar el pedido.'),
              { code: 'INSUFFICIENT_STOCK', status: 409, detail: insufficientItems },
            );
          }

          const updated = await repo.updateStatus(tenantId, cardId, 'done');
          if (!updated) {
            await client.query('ROLLBACK');
            throw Object.assign(new Error('No se encontró la tarjeta.'), { code: 'NOT_FOUND', status: 404 });
          }

          await repo.markStockDecremented(tenantId, cardId);

          await auditRepo.insert(tenantId, {
            actorId,
            action: 'stock_decremented',
            payload: {
              cardId,
              orderNumber: card.orderNumber,
              items: card.items.map(i => ({ name: i.name, quantity: i.quantity })),
            },
          });

          await auditRepo.insert(tenantId, {
            actorId,
            action: 'card_status_changed',
            payload: { cardId, orderNumber: card.orderNumber, from: card.status, to: 'done' },
          });

          if (card.externalClientId) {
            const consumption = await recalculateBimonthlyConsumption(client, tenantId, card.externalClientId);
            await checkAndCreateSuggestion(client, tenantId, card.externalClientId, consumption);
          }

          await client.query('COMMIT');
          enqueueStatusChangedEmailAsync(tenantId, updated, 'done');
          return updated;
        } catch (e: unknown) {
          try { await client.query('ROLLBACK'); } catch { /* ignore */ }
          const pg = e as { code?: string };
          if (pg.code === '40001' && attempt < MAX_RETRIES - 1) {
            await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
            continue;
          }
          throw e;
        } finally {
          client.release();
        }
      }
      throw Object.assign(
        new Error('Error de concurrencia al completar el pedido. Intenta de nuevo.'),
        { code: 'SERIALIZATION_FAILURE', status: 503 },
      );
    }

    if (targetStatus === 'canceled' && card.stockDecremented) {
      const MAX_RETRIES = 3;
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        const client = await db.connect();
        try {
          await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const repo = kanbanCardRepository(client);
          const stockRepo = stockEntryRepository(client);
          const itemRepo = inventoryItemRepository(client);
          const auditRepo = auditLogRepository(client);

          const revertedItems: { name: string; quantity: number }[] = [];

          for (const item of card.items) {
            const itemId = (item as { itemId?: string }).itemId;
            if (!itemId) continue;

            const incremented = await stockRepo.incrementStock(tenantId, itemId, item.quantity);

            const existing = await itemRepo.findById(tenantId, itemId);
            if (existing && incremented) {
              const newAlertStatus = evaluateAlertStatus(
                incremented.newQty,
                existing.warningThreshold,
                existing.criticalThreshold,
              );
              if (newAlertStatus !== existing.alertStatus) {
                await applyAlertStatus(client, tenantId, itemId, newAlertStatus);
                if (newAlertStatus === 'critical') {
                  enqueueCriticalAlertEmailAsync(tenantId, itemId, existing.name, existing.sku, incremented.newQty, existing.criticalThreshold);
                }
              }
            }

            revertedItems.push({ name: item.name, quantity: item.quantity });
          }

          const updated = await repo.updateStatus(tenantId, cardId, 'canceled');
          if (!updated) {
            await client.query('ROLLBACK');
            throw Object.assign(new Error('No se encontró la tarjeta.'), { code: 'NOT_FOUND', status: 404 });
          }

          await repo.markStockReverted(tenantId, cardId);

          await auditRepo.insert(tenantId, {
            actorId,
            action: 'card_canceled_with_revert',
            payload: {
              cardId,
              orderNumber: card.orderNumber,
              items: revertedItems,
            },
          });

          await auditRepo.insert(tenantId, {
            actorId,
            action: 'card_status_changed',
            payload: { cardId, orderNumber: card.orderNumber, from: card.status, to: 'canceled' },
          });

          await client.query('COMMIT');
          enqueueStatusChangedEmailAsync(tenantId, updated, 'canceled');
          return updated;
        } catch (e: unknown) {
          try { await client.query('ROLLBACK'); } catch { /* ignore */ }
          const pg = e as { code?: string };
          if (pg.code === '40001' && attempt < MAX_RETRIES - 1) {
            await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
            continue;
          }
          throw e;
        } finally {
          client.release();
        }
      }
      throw Object.assign(
        new Error('Error de concurrencia al cancelar el pedido. Intenta de nuevo.'),
        { code: 'SERIALIZATION_FAILURE', status: 503 },
      );
    }

    // Cancelar pedido activo (stock no decrementado) → liberar committed_quantity
    if (targetStatus === 'canceled' && !card.stockDecremented) {
      const MAX_RETRIES = 3;
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        const client = await db.connect();
        try {
          await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const repo = kanbanCardRepository(client);
          const itemRepo = inventoryItemRepository(client);
          const auditRepo = auditLogRepository(client);

          for (const item of card.items) {
            const itemId = (item as { itemId?: string }).itemId;
            if (itemId) {
              await itemRepo.decrementCommitted(tenantId, itemId, item.quantity);
            }
          }

          const updated = await repo.updateStatus(tenantId, cardId, 'canceled');
          if (!updated) {
            await client.query('ROLLBACK');
            throw Object.assign(new Error('No se encontró la tarjeta.'), { code: 'NOT_FOUND', status: 404 });
          }

          await auditRepo.insert(tenantId, {
            actorId,
            action: 'card_status_changed',
            payload: { cardId, orderNumber: card.orderNumber, from: card.status, to: 'canceled' },
          });

          await client.query('COMMIT');
          enqueueStatusChangedEmailAsync(tenantId, updated, 'canceled');
          return updated;
        } catch (e: unknown) {
          try { await client.query('ROLLBACK'); } catch { /* ignore */ }
          const pg = e as { code?: string };
          if (pg.code === '40001' && attempt < MAX_RETRIES - 1) {
            await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
            continue;
          }
          throw e;
        } finally {
          client.release();
        }
      }
      throw Object.assign(
        new Error('Error de concurrencia al cancelar el pedido. Intenta de nuevo.'),
        { code: 'SERIALIZATION_FAILURE', status: 503 },
      );
    }

    // Transición regular (sin decremento de stock)
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const repo = kanbanCardRepository(client);
      const auditRepo = auditLogRepository(client);

      const updated = await repo.updateStatus(tenantId, cardId, targetStatus);
      if (!updated) {
        await client.query('ROLLBACK');
        throw Object.assign(new Error('No se encontró la tarjeta.'), { code: 'NOT_FOUND', status: 404 });
      }

      await auditRepo.insert(tenantId, {
        actorId,
        action: 'card_status_changed',
        payload: { cardId, orderNumber: card.orderNumber, from: card.status, to: targetStatus },
      });

      await client.query('COMMIT');
      enqueueStatusChangedEmailAsync(tenantId, updated, targetStatus);
      return updated;
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    } finally {
      client.release();
    }
  },

  async updateLogistics(
    tenantId: string,
    cardId: string,
    fields: { shippingCost?: number | null; deliveryAddressId?: string | null },
  ): Promise<KanbanCard> {
    if (fields.shippingCost !== undefined && fields.shippingCost !== null && fields.shippingCost <= 0) {
      throw Object.assign(
        new Error('El costo de envío debe ser un número positivo.'),
        { code: 'VALIDATION_ERROR', status: 400 },
      );
    }
    const repo = kanbanCardRepository(db);
    const card = await repo.getById(tenantId, cardId);
    if (!card) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }
    const updated = await repo.updateLogistics(tenantId, cardId, fields);
    if (!updated) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }
    return updated;
  },

  async sendQuoteEmail(
    tenantId: string,
    cardId: string,
    emailOverride?: string,
  ): Promise<void> {
    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (emailOverride !== undefined && !EMAIL_REGEX.test(emailOverride)) {
      throw Object.assign(
        new Error('El formato del correo electrónico es inválido.'),
        { code: 'VALIDATION_ERROR', status: 400 },
      );
    }

    const repo = kanbanCardRepository(db);
    const card = await repo.getById(tenantId, cardId);
    if (!card) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }
    if (card.type !== 'quote') {
      throw Object.assign(
        new Error('Esta acción solo está disponible para tarjetas de tipo cotización.'),
        { code: 'INVALID_OPERATION', status: 422 },
      );
    }

    let recipientEmail: string;
    if (emailOverride) {
      recipientEmail = emailOverride;
    } else {
      const clientEmail = card.externalClientId
        ? await clientRepository(db).findEmailById(tenantId, card.externalClientId)
        : null;
      if (!clientEmail) {
        throw Object.assign(
          new Error('El cliente no tiene correo registrado. Proporciona un correo en el body.'),
          { code: 'VALIDATION_ERROR', status: 400 },
        );
      }
      recipientEmail = clientEmail;
    }

    const tenantResult = await db.query<{ name: string }>(
      'SELECT name FROM tenants WHERE id = $1',
      [tenantId],
    );
    const tenantName = tenantResult.rows[0]?.name ?? tenantId;

    const { subject, body } = composeQuoteEmail(card.orderNumber, tenantName, card.items);
    await emailQueueService.enqueueEmail({ tenantId, to: recipientEmail, subject, body, orderId: card.id });
  },

  async generateRemision(tenantId: string, cardId: string, actorId: string): Promise<string> {
    const cardRepo = kanbanCardRepository(db);
    const card = await cardRepo.getById(tenantId, cardId);
    if (!card) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }
    if (card.tenantId !== tenantId) {
      throw Object.assign(new Error('No autorizado.'), { code: 'FORBIDDEN', status: 403 });
    }

    let client: RemisionData['client'] = null;
    if (card.externalClientId) {
      const clientRecord = await clientRepository(db).findById(tenantId, card.externalClientId);
      if (clientRecord) {
        client = {
          name: clientRecord.name || null,
          rfc: clientRecord.rfc || null,
          fiscalAddress: clientRecord.fiscalAddress || null,
          phone1: clientRecord.phone1 || null,
        };
      }
    }

    const tenantResult = await db.query<{ name: string }>(
      'SELECT name FROM tenants WHERE id = $1',
      [tenantId],
    );
    const tenantName = tenantResult.rows[0]?.name ?? tenantId;

    await auditLogRepository(db).insert(tenantId, {
      actorId,
      action: 'remision_printed',
      payload: { cardId, orderNumber: card.orderNumber, clientId: card.externalClientId },
    });

    const items: RemisionData['items'] = card.items.map(item => ({
      sku: (item['sku'] as string | undefined) ?? '',
      name: item.name,
      unit: (item['unit'] as string | undefined) ?? 'caja',
      quantity: item.quantity,
      unitPriceAfterDiscount: (item['unitPriceAfterDiscount'] as number | undefined) ?? 0,
    }));

    const data: RemisionData = {
      orderNumber: card.orderNumber,
      generatedAt: new Date().toLocaleDateString('es-MX'),
      tenantName,
      client,
      items,
    };

    return buildRemisionHtml(data);
  },

  async deleteCard(
    tenantId: string,
    cardId: string,
    actorId: string,
    actorRole: string,
  ): Promise<void> {
    const ALLOWED_ROLES = ['admin', 'super_admin', 'godmode'];
    if (!ALLOWED_ROLES.includes(actorRole)) {
      throw Object.assign(new Error('Permisos insuficientes para eliminar tarjetas.'), { code: 'FORBIDDEN', status: 403 });
    }

    const cardRepo = kanbanCardRepository(db);
    const card = await cardRepo.getById(tenantId, cardId);
    if (!card) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }

    if (card.status !== 'canceled' && card.status !== 'done') {
      throw Object.assign(
        new Error('Solo se pueden eliminar tarjetas canceladas o entregadas.'),
        { code: 'INVALID_OPERATION', status: 422 },
      );
    }

    if (card.stockDecremented) {
      const MAX_RETRIES = 3;
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        const client = await db.connect();
        try {
          await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          await revertStockTransaction(client, tenantId, card);
          await kanbanCardRepository(client).deleteCard(tenantId, cardId);
          await auditLogRepository(client).insert(tenantId, {
            actorId,
            action: 'card_deleted',
            payload: { cardId, orderNumber: card.orderNumber, status: card.status, stockReverted: true },
          });
          await client.query('COMMIT');
          return;
        } catch (e: unknown) {
          try { await client.query('ROLLBACK'); } catch { /* ignore */ }
          const pg = e as { code?: string };
          if (pg.code === '40001' && attempt < MAX_RETRIES - 1) {
            await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
            continue;
          }
          throw e;
        } finally {
          client.release();
        }
      }
      throw Object.assign(
        new Error('Error de concurrencia al eliminar la tarjeta. Intenta de nuevo.'),
        { code: 'SERIALIZATION_FAILURE', status: 503 },
      );
    }

    // Stock no decrementado — eliminar directamente
    const deleted = await cardRepo.deleteCard(tenantId, cardId);
    if (!deleted) {
      throw Object.assign(new Error('No se encontró la tarjeta solicitada.'), { code: 'NOT_FOUND', status: 404 });
    }
    await auditLogRepository(db).insert(tenantId, {
      actorId,
      action: 'card_deleted',
      payload: { cardId, orderNumber: card.orderNumber, status: card.status, stockReverted: false },
    });
  },
};

async function revertStockTransaction(
  client: DbClient,
  tenantId: string,
  card: KanbanCard,
): Promise<void> {
  const stockRepo = stockEntryRepository(client);
  const itemRepo = inventoryItemRepository(client);

  for (const item of card.items) {
    const itemId = (item as { itemId?: string }).itemId;
    if (!itemId) continue;

    const incremented = await stockRepo.incrementStock(tenantId, itemId, item.quantity);
    const existing = await itemRepo.findById(tenantId, itemId);
    if (existing && incremented) {
      const newAlertStatus = evaluateAlertStatus(
        incremented.newQty,
        existing.warningThreshold,
        existing.criticalThreshold,
      );
      if (newAlertStatus !== existing.alertStatus) {
        await applyAlertStatus(client, tenantId, itemId, newAlertStatus);
      }
    }
  }
}

const ALERT_COOLDOWN_MS = 60 * 60 * 1000; // 1 hora
const POLICY_COLUMNS_FOR_ALERTS = ['backlog', 'new', 'todo', 'awaiting_restock'] as const;

async function evaluateTimeAlertsAsync(
  tenantId: string,
  cards: KanbanCardCompact[],
): Promise<void> {
  try {
    const policies = await kanbanPolicyRepository(db).getPoliciesByTenant(tenantId);
    const policyByColumn = new Map(policies.map(p => [p.columnName, p]));

    // Solo evaluar columnas activas (excluye done/canceled)
    const relevantCards = cards.filter(c =>
      (POLICY_COLUMNS_FOR_ALERTS as readonly string[]).includes(c.status),
    );

    const cardRepo = kanbanCardRepository(db);
    const notifRepo = notificationRepository(db);

    // Obtener admins del tenant para la notificación
    const admins = await userRepository(db).listByTenant(tenantId);
    const adminAndSuperAdmins = admins.filter(u => u.role === 'admin' || u.role === 'super_admin');
    if (adminAndSuperAdmins.length === 0) return;

    const now = Date.now();

    for (const card of relevantCards) {
      const policy = policyByColumn.get(card.status as typeof POLICY_COLUMNS_FOR_ALERTS[number]);
      if (!policy?.maxTimeHours) continue;

      const hoursInColumn = (now - card.statusChangedAt.getTime()) / 3_600_000;
      if (hoursInColumn < policy.maxTimeHours) continue;

      // Obtener lastTimeAlertSentAt desde el registro completo
      const fullCard = await cardRepo.getById(tenantId, card.id);
      if (!fullCard) continue;

      const lastAlert = fullCard.lastTimeAlertSentAt;
      if (lastAlert && now - lastAlert.getTime() < ALERT_COOLDOWN_MS) continue;

      // Columna legible para el mensaje
      const COLUMN_LABELS: Record<string, string> = {
        backlog: 'Backlog',
        new: 'Nuevo',
        todo: 'Por hacer',
        awaiting_restock: 'En espera de reposición',
      };
      const columnLabel = COLUMN_LABELS[card.status] ?? card.status;

      // Crear notificación para cada admin/super_admin del tenant
      for (const _admin of adminAndSuperAdmins) {
        await notifRepo.insert(tenantId, 'kanban_time_exceeded', {
          cardId: card.id,
          orderNumber: card.orderNumber,
          column: card.status,
          columnLabel,
          maxTimeHours: policy.maxTimeHours,
          hoursInColumn: Math.floor(hoursInColumn),
          message: `El pedido ${card.orderNumber} lleva más de ${policy.maxTimeHours}h en '${columnLabel}'`,
        });
      }

      await cardRepo.updateLastTimeAlertSentAt(tenantId, card.id);
    }
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', message: 'Time alert evaluation failed', tenantId, error: String(err) }));
  }
}

async function enqueueStatusChangedEmailAsync(
  tenantId: string,
  card: KanbanCard,
  newStatus: KanbanStatus,
): Promise<void> {
  if (!card.externalClientId) return;
  try {
    const email = await clientRepository(db).findEmailById(tenantId, card.externalClientId);
    if (!email) {
      console.warn(JSON.stringify({ level: 'warn', message: 'No email configured for external client', clientId: card.externalClientId }));
      return;
    }
    const { subject, body } = composeStatusChangedEmail(card.orderNumber, newStatus, card.items);
    await emailQueueService.enqueueEmail({ tenantId, to: email, subject, body, orderId: card.id });
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', message: 'Email enqueue failed', tenantId, error: String(err) }));
  }
}
